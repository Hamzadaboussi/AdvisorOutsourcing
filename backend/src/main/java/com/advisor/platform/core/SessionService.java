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

    public SessionService(SessionRepo repo, EventStore events, PresenceService presence, AdapterRegistry adapters,
                          MessageService messages, Props props, Clock clock, JdbcClient jdbc,
                          ScheduledThreadPoolExecutor scheduler) {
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
        Instant now = clock.instant();
        Sess s = new Sess("s-" + UUID.randomUUID().toString().substring(0, 8), accountId, externalId, clientName,
                hint, "OFFERED", null, now, now.plusMillis(props.offerMs()), null, null, props.packMs(), null, null);
        repo.insertOffered(s);
        for (String advisorId : presence.onlineAdvisors()) announce(s, advisorId);
        later(s.id(), props.offerMs(), () -> expireOffer(s.id()));
        return s;
    }

    private void announce(Sess s, String advisorId) {
        events.append("request_offered", EventStore.advisor(advisorId), s.id(), Map.of(
                "sessionId", s.id(), "clientName", s.clientName(), "clientHint", s.clientHint() == null ? "" : s.clientHint(),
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

    private void expireOffer(String sessionId) {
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
        started.put("startedAt", now.toString());
        started.put("endAt", endAt.toString());
        started.put("packMs", s.packMs());
        started.put("backlog", messages.transcript(sessionId));
        events.append("session_started", EventStore.advisor(advisorId), sessionId, started);
        scheduleClock(sessionId, endAt);
        try {
            adapters.adapter(s.accountId()).accept(s.externalId());
        } catch (RuntimeException e) {
            log.warn("could not tell the channel that {} was accepted: {}", sessionId, e.toString());
        }
        presence.refresh(advisorId);
        return Map.of("sessionId", sessionId, "endAt", endAt.toString());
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
