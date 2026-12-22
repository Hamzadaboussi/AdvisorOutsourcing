package com.advisor.platform.core;

import com.advisor.platform.adapter.AdapterHealth;
import com.advisor.platform.adapter.AdapterRegistry;
import com.advisor.platform.store.EventStore;
import com.advisor.platform.store.Sess;
import com.advisor.platform.store.SessionRepo;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** The lifecycle of a session: offered, claimed, timed, over, ended. The server owns the clock. */
@Service
public class SessionService {
    private static final Logger log = LoggerFactory.getLogger(SessionService.class);

    private final SessionRepo repo;
    private final EventStore events;
    private final PresenceService presence;
    private final AdapterRegistry adapters;
    private final MessageService messages;
    private final Props props;
    private final Clock clock;
    private final JdbcClient jdbc;
    private final ScheduledThreadPoolExecutor scheduler;
    private final Map<String, List<ScheduledFuture<?>>> timers = new ConcurrentHashMap<>();
    private final Expectations expectations;
    private final long offerSeenMs;
    private final long acceptMs;
    private final long hangupMs;

    public SessionService(SessionRepo repo, EventStore events, PresenceService presence, AdapterRegistry adapters,
                          MessageService messages, Props props, Clock clock, JdbcClient jdbc,
                          ScheduledThreadPoolExecutor scheduler, Expectations expectations,
                          @Value("${advisor.assert.offer-seen-ms:2500}") long offerSeenMs,
                          @Value("${advisor.assert.accept-ms:6000}") long acceptMs,
                          @Value("${advisor.assert.hangup-ms:8000}") long hangupMs) {
        this.expectations = expectations;
        this.offerSeenMs = offerSeenMs;
        this.acceptMs = acceptMs;
        this.hangupMs = hangupMs;
        this.repo = repo;
        this.events = events;
        this.presence = presence;
        this.adapters = adapters;
        this.messages = messages;
        this.props = props;
        this.clock = clock;
        this.jdbc = jdbc;
        this.scheduler = scheduler;
    }

    // ---------------------------------------------------------------- offers

    public Sess offer(String accountId, String externalId, String clientName, String hint) {
        var existing = repo.findOpen(accountId, externalId);
        if (existing.isPresent()) return existing.get(); // a repeated offer from the channel is not a new request
        // never two sessions with the same client at once: a second request from a client who is already waiting or chatting is dropped
        var sameClient = repo.findOpenClient(accountId, clientName);
        if (sameClient.isPresent()) {
            log.info("request {} from {} ignored: already {} with this client ({})", externalId, clientName, sameClient.get().state(), sameClient.get().id());
            return sameClient.get();
        }
        Instant now = clock.instant();
        Sess s = new Sess("s-" + UUID.randomUUID().toString().substring(0, 8), accountId, externalId, clientName,
                hint, "OFFERED", null, now, now.plusMillis(props.offerMs()), null, null, props.packMs(), null, null);
        repo.insertOffered(s);
        var online = presence.onlineAdvisors();
        // at least one advisor's screen must confirm it showed the request (registered first: the answer can come at once)
        if (online.isEmpty()) expectations.warn("OFFER_SEEN", s.id(), s.id(), "no advisor was online to receive the request");
        else expectations.expect("OFFER_SEEN", s.id(), s.id(), null, offerSeenMs, null);
        for (String advisorId : online) announce(s, advisorId);
        later(s.id(), props.offerMs(), () -> expireOffer(s.id()));
        return s;
    }

    private void announce(Sess s, String advisorId) {
        events.append("request_offered", EventStore.advisor(advisorId), s.id(), Map.of(
                "sessionId", s.id(), "clientName", s.clientName(), "market", repo.market(s.accountId()), "clientHint", s.clientHint() == null ? "" : s.clientHint(),
                "offerExpiresAt", s.offerExpiresAt().toString()));
    }

    /** An advisor who just became available sees the offers that are still open. */
    @EventListener
    public void onPresence(PresenceService.PresenceChanged e) {
        if (!"ONLINE".equals(e.state())) return;
        Instant now = clock.instant();
        for (Sess s : repo.byState("OFFERED")) {
            if (s.offerExpiresAt().isAfter(now)) announce(s, e.advisorId());
        }
    }

    public void expireOffer(String sessionId) {
        if (repo.expireOffer(sessionId)) {
            events.append("request_expired", EventStore.ALL, sessionId, Map.of("sessionId", sessionId));
        }
    }

    // ----------------------------------------------------------------- claim

    public Map<String, Object> claim(String advisorId, String sessionId) {
        String eff = presence.effective(advisorId);
        if ("BUSY".equals(eff)) throw new CommandException("AT_CAPACITY", "You already hold the maximum number of sessions.");
        if (!"ONLINE".equals(eff)) throw new CommandException("NOT_ONLINE", "Go online to claim requests.");
        Sess s = repo.get(sessionId).orElseThrow(() -> new CommandException("NOT_FOUND", "Unknown session."));
        Instant now = clock.instant();
        Instant endAt = now.plusMillis(s.packMs());
        if (!repo.claim(sessionId, advisorId, now, endAt)) {
            Sess cur = repo.get(sessionId).orElse(s);
            if ("OFFERED".equals(cur.state()) || "EXPIRED".equals(cur.state())) {
                throw new CommandException("EXPIRED", "This request is no longer open.");
            }
            throw new CommandException("TAKEN", "Another advisor took this request.");
        }
        cancelTimers(sessionId); // the offer expiry is no longer relevant
        events.append("request_taken", EventStore.ALL, sessionId, Map.of("sessionId", sessionId, "byAdvisorId", advisorId));
        Map<String, Object> started = new LinkedHashMap<>();
        started.put("sessionId", sessionId);
        started.put("advisorId", advisorId);
        started.put("clientName", s.clientName());
        started.put("market", repo.market(s.accountId()));
        started.put("channel", repo.channelOf(s.accountId()));
        started.put("startedAt", now.toString());
        started.put("endAt", endAt.toString());
        started.put("packMs", s.packMs());
        started.put("backlog", messages.transcript(sessionId));
        events.append("session_started", EventStore.advisor(advisorId), sessionId, started);
        scheduleClock(sessionId, endAt);
        expectations.fulfil("OFFER_SEEN", sessionId, "claimed by " + advisorId);
        // the marketplace must show the chat as open; if not, try once more, then give up honestly
        expectations.expect("ACCEPT_APPLIED", sessionId, sessionId, advisorId, acceptMs, () -> acceptFailed(sessionId));
        tryAccept(s);
        later(sessionId, acceptMs / 2, () -> {
            if (expectations.isPending("ACCEPT_APPLIED", sessionId)) tryAccept(s);
        });
        presence.refresh(advisorId);
        return Map.of("sessionId", sessionId, "endAt", endAt.toString());
    }

    private void tryAccept(Sess s) {
        try {
            adapters.adapter(s.accountId()).accept(s.externalId());
        } catch (RuntimeException e) {
            log.warn("could not tell the channel that {} was accepted: {}", s.id(), e.toString());
        }
    }

    /** The marketplace never showed the chat as open: the advisor must not sit in a chat that does not exist. */
    private void acceptFailed(String sessionId) {
        repo.get(sessionId).filter(x -> "ACTIVE".equals(x.state())).ifPresent(x -> over(sessionId, "ACCEPT_FAILED"));
    }

    /** The marketplace shows the chat as open. */
    public void siteStarted(String accountId, String externalId) {
        repo.findOpen(accountId, externalId).ifPresent(s -> expectations.fulfil("ACCEPT_APPLIED", s.id(), "the marketplace shows the chat as open"));
    }

    /** The marketplace shows the chat as closed (we asked, or the client did, or time ran out). */
    public void siteClosed(String accountId, String externalId) {
        repo.findLatest(accountId, externalId).ifPresent(s -> expectations.fulfil("HANGUP_APPLIED", s.id(), "the marketplace shows the chat as closed"));
    }

    // ----------------------------------------------------------------- clock

    private void scheduleClock(String sessionId, Instant endAt) {
        cancelTimers(sessionId);
        long toEnd = Duration.between(clock.instant(), endAt).toMillis();
        for (int w : props.warnSeconds()) {
            long at = toEnd - w * 1000L;
            if (at > 0) later(sessionId, at, () -> warn(sessionId, w));
        }
        later(sessionId, Math.max(0, toEnd), () -> over(sessionId, "TIME"));
    }

    private void warn(String sessionId, int seconds) {
        repo.get(sessionId).filter(s -> "ACTIVE".equals(s.state())).ifPresent(s ->
                events.append("session_warning", EventStore.advisor(s.advisorId()), sessionId,
                        Map.of("sessionId", sessionId, "secondsLeft", seconds)));
    }

    public void over(String sessionId, String reason) {
        if (!repo.markOver(sessionId, reason)) return;
        cancelTimers(sessionId);
        Sess s = repo.get(sessionId).orElseThrow();
        events.append("session_over", EventStore.advisor(s.advisorId()), sessionId,
                Map.of("sessionId", sessionId, "reason", reason));
        presence.refresh(s.advisorId());
    }

    public void extend(String accountId, String externalId, long extraMs) {
        repo.findOpen(accountId, externalId).ifPresent(s -> {
            if ("OFFERED".equals(s.state())) return;
            Instant base = s.endAt() != null && s.endAt().isAfter(clock.instant()) ? s.endAt() : clock.instant();
            Instant newEnd = base.plusMillis(extraMs);
            if ("OVER".equals(s.state())) repo.reopen(s.id(), newEnd); else repo.setEnd(s.id(), newEnd);
            scheduleClock(s.id(), newEnd);
            events.append("pack_extended", EventStore.advisor(s.advisorId()), s.id(),
                    Map.of("sessionId", s.id(), "endAt", newEnd.toString()));
            presence.refresh(s.advisorId());
        });
    }

    // ------------------------------------------------------- ending, notes

    public void clientEnded(String accountId, String externalId) {
        repo.findOpen(accountId, externalId).ifPresent(s -> {
            if ("OFFERED".equals(s.state())) expireOffer(s.id());
            else if ("ACTIVE".equals(s.state())) over(s.id(), "CLIENT_HANGUP");
        });
    }

    public void hangUp(String advisorId, String sessionId) {
        Sess s = owned(advisorId, sessionId);
        expectations.expect("HANGUP_APPLIED", sessionId, sessionId, advisorId, hangupMs, null);
        try {
            adapters.adapter(s.accountId()).hangUp(s.externalId());
        } catch (RuntimeException e) {
            log.warn("hang up could not reach the channel for {}: {}", sessionId, e.toString());
        }
        over(sessionId, "ADVISOR_HANGUP");
    }

    public String saveNote(String advisorId, String sessionId, String text, String mood) {
        Sess s = owned(advisorId, sessionId);
        if (!"OVER".equals(s.state())) throw new CommandException("NOT_OVER", "The note can be written when the session is over.");
        String noteId = "n-" + UUID.randomUUID().toString().substring(0, 8);
        jdbc.sql("INSERT INTO note (id, session_id, body, mood, ts) VALUES (?,?,?,?,?)")
                .params(noteId, sessionId, text == null ? "" : text, mood, Timestamp.from(clock.instant())).update();
        repo.markEnded(sessionId, clock.instant());
        events.append("session_ended", EventStore.advisor(advisorId), sessionId, Map.of("sessionId", sessionId, "noteId", noteId));
        presence.refresh(advisorId);
        return noteId;
    }

    /** The admin moves a live session to another advisor. */
    public void takeover(String sessionId, String toAdvisorId) {
        Sess s = repo.get(sessionId).orElseThrow(() -> new CommandException("NOT_FOUND", "Unknown session."));
        if (!"ACTIVE".equals(s.state()) && !"OVER".equals(s.state())) {
            throw new CommandException("BAD_STATE", "Only a live session can be taken over.");
        }
        String from = s.advisorId();
        repo.reassign(sessionId, toAdvisorId);
        Sess n = repo.get(sessionId).orElseThrow();
        Map<String, Object> started = new LinkedHashMap<>();
        started.put("sessionId", sessionId);
        started.put("advisorId", toAdvisorId);
        started.put("clientName", n.clientName());
        started.put("market", repo.market(n.accountId()));
        started.put("channel", repo.channelOf(n.accountId()));
        started.put("startedAt", n.startedAt().toString());
        started.put("endAt", n.endAt().toString());
        started.put("packMs", n.packMs());
        started.put("backlog", messages.transcript(sessionId));
        started.put("takenOverFrom", from);
        events.append("session_started", EventStore.advisor(toAdvisorId), sessionId, started);
        presence.refresh(from);
        presence.refresh(toAdvisorId);
    }

    public void channelLost(String accountId) {
        for (Sess s : repo.activeOfAccount(accountId)) over(s.id(), "CHANNEL_LOST");
    }

    // ------------------------------------------------------------- recovery

    /** After a restart the clocks come back from the database, not from memory. */
    @EventListener(ApplicationReadyEvent.class)
    public void recover() {
        Instant now = clock.instant();
        for (Sess s : repo.byState("OFFERED")) {
            if (s.offerExpiresAt().isAfter(now)) later(s.id(), Duration.between(now, s.offerExpiresAt()).toMillis(), () -> expireOffer(s.id()));
            else expireOffer(s.id());
        }
        for (Sess s : repo.byState("ACTIVE")) {
            if (s.endAt().isAfter(now)) scheduleClock(s.id(), s.endAt()); else over(s.id(), "TIME");
        }
        log.info("session clocks recovered");
    }

    // ---------------------------------------------------------------- utils

    /** An advisor flags a sensitive chat: the supervisors' feed gets an event (it is stored with the rest of the log). */
    public void alertSupervisor(String advisorId, String sessionId, String reason) {
        Sess s = owned(advisorId, sessionId);
        events.append("supervisor_alert", EventStore.ADMIN, s.id(), Map.of("sessionId", s.id(), "advisorId", advisorId, "clientName", s.clientName(),
                "reason", reason == null ? "" : reason.substring(0, Math.min(300, reason.length()))));
    }

    private Sess owned(String advisorId, String sessionId) {
        Sess s = repo.get(sessionId).orElseThrow(() -> new CommandException("NOT_FOUND", "Unknown session."));
        if (!advisorId.equals(s.advisorId())) throw new CommandException("NOT_OWNER", "This is not your session.");
        return s;
    }

    private void later(String sessionId, long ms, Runnable r) {
        ScheduledFuture<?> f = scheduler.schedule(() -> {
            try {
                r.run();
            } catch (Exception e) {
                log.error("timer failed for {}", sessionId, e);
            }
        }, ms, TimeUnit.MILLISECONDS);
        timers.computeIfAbsent(sessionId, k -> java.util.Collections.synchronizedList(new ArrayList<>())).add(f);
    }

    private void cancelTimers(String sessionId) {
        List<ScheduledFuture<?>> l = timers.remove(sessionId);
        if (l != null) l.forEach(f -> f.cancel(false));
    }

    public AdapterHealth channel(String accountId) { return adapters.health(accountId); }
}
