package com.advisor.platform.core;

import com.advisor.platform.adapter.AdapterHealth;
import com.advisor.platform.adapter.AdapterRegistry;
import com.advisor.platform.adapter.AdapterSink.SiteChat;
import com.advisor.platform.adapter.AdapterSink.SiteRequest;
import com.advisor.platform.adapter.AdapterSink.ThreadMsg;
import com.advisor.platform.store.EventStore;
import com.advisor.platform.store.Sess;
import com.advisor.platform.store.SessionRepo;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Keeps our chat history honest. The marketplace page is the truth about what was said; we ask it regularly
 * (and after every chat) and compare. Differences that survive a settling period are repaired when that is
 * safe (a client message we never received) and always recorded and shown to the admin.
 */
@Service
public class Reconciler {
    private static final Logger log = LoggerFactory.getLogger(Reconciler.class);

    private final JdbcClient jdbc;
    private final SessionRepo repo;
    private final SessionService sessions;
    private final MessageService messages;
    private final AdapterRegistry adapters;
    private final EventStore events;
    private final Clock clock;
    private final ScheduledThreadPoolExecutor scheduler;
    private final long everyMs;
    private final long settleMs;
    /** difference -> when it was first seen; it only counts once it has been there for the settle time */
    private final Map<String, Instant> firstSeen = new ConcurrentHashMap<>();

    public Reconciler(JdbcClient jdbc, SessionRepo repo, SessionService sessions, MessageService messages,
                      AdapterRegistry adapters, EventStore events, Clock clock, ScheduledThreadPoolExecutor scheduler,
                      @Value("${advisor.reconcile-ms:15000}") long everyMs,
                      @Value("${advisor.reconcile-settle-ms:4000}") long settleMs) {
        this.jdbc = jdbc;
        this.repo = repo;
        this.sessions = sessions;
        this.messages = messages;
        this.adapters = adapters;
        this.events = events;
        this.clock = clock;
        this.scheduler = scheduler;
        this.everyMs = everyMs;
        this.settleMs = settleMs;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        scheduler.scheduleWithFixedDelay(() -> {
            try {
                for (var a : adapters.all()) checkAccount(a.accountId());
            } catch (Exception e) {
                log.error("reconcile tick failed", e);
            }
        }, everyMs, everyMs, TimeUnit.MILLISECONDS);
    }

    /** A chat that just finished gets one last comparison, so the stored history is final. */
    @EventListener
    public void onEvent(EventStore.Appended a) {
        if (!"session_over".equals(a.event().type()) || a.event().sessionId() == null) return;
        repo.get(a.event().sessionId()).ifPresent(s ->
                scheduler.schedule(() -> ask(s.accountId(), s.externalId()), Math.max(300, settleMs / 4), TimeUnit.MILLISECONDS));
        // and once more after the settle time, because a difference must have been seen for that long
        repo.get(a.event().sessionId()).ifPresent(s ->
                scheduler.schedule(() -> ask(s.accountId(), s.externalId()), settleMs + 600, TimeUnit.MILLISECONDS));
    }

    /** Ask the marketplace what it shows now: everything, then every chat we still care about. */
    public void checkAccount(String accountId) {
        if (adapters.health(accountId) != AdapterHealth.LIVE) return;
        ask(accountId, null);
        for (Sess s : repo.byState("ACTIVE", "OVER")) if (s.accountId().equals(accountId)) ask(accountId, s.externalId());
        // chats that just finished are compared once more: whatever was lost while we were blind shows up here
        for (Sess s : repo.endedSince(clock.instant().minus(Duration.ofMinutes(10)))) if (s.accountId().equals(accountId)) ask(accountId, s.externalId());
    }

    private void ask(String accountId, String ext) {
        try {
            adapters.adapter(accountId).requestSync(ext);
        } catch (RuntimeException e) {
            log.debug("could not ask {} for a sync: {}", accountId, e.toString());
        }
    }

    // ------------------------------------------------------------------ thread

    public void onThread(String accountId, String ext, String siteState, List<ThreadMsg> site) {
        Sess s = repo.findLatest(accountId, ext).orElse(null);
        if (s == null || s.advisorId() == null && !"ACTIVE".equals(s.state()) && !"OVER".equals(s.state()) && !"ENDED".equals(s.state())) return;
        Set<String> holding = new HashSet<>();
        Instant now = clock.instant();
        var rows = messages.rows(s.id());

        // ---- what the client said: compared position by position
        List<String> siteClient = site.stream().filter(m -> "client".equals(m.from())).map(ThreadMsg::text).toList();
        Map<Integer, String> have = new HashMap<>();
        for (var r : rows) if ("in".equals(r.get("dir")) && r.get("seq") != null) have.put(((Number) r.get("seq")).intValue(), (String) r.get("text"));
        boolean positional = rows.stream().noneMatch(r -> "in".equals(r.get("dir")) && r.get("seq") == null);
        if (positional) {
            for (int k = 1; k <= siteClient.size(); k++) {
                String text = siteClient.get(k - 1);
                String id = s.id() + "|MISSING_CLIENT_MSG|" + k;
                if (!have.containsKey(k)) {
                    holding.add(id);
                    if (settled(id, now)) {
                        messages.recoverIncoming(s, text, k);
                        issue(s.id(), "MISSING_CLIENT_MSG", "k" + k, "the marketplace shows client message #" + k + " that we never received: \"" + text + "\"", true);
                    }
                } else if (!norm(have.get(k)).equals(norm(text))) {
                    String mid = s.id() + "|TEXT_MISMATCH|" + k;
                    holding.add(mid);
                    if (settled(mid, now)) issue(s.id(), "TEXT_MISMATCH", "k" + k, "client message #" + k + " differs: we have \"" + have.get(k) + "\", the page shows \"" + text + "\"", false);
                }
            }
            for (int k : have.keySet()) {
                if (k > siteClient.size() && siteClient.size() > 0) {
                    String id = s.id() + "|PHANTOM_CLIENT_MSG|" + k;
                    holding.add(id);
                    if (settled(id, now)) issue(s.id(), "PHANTOM_CLIENT_MSG", "k" + k, "we hold client message #" + k + " that the page does not show", false);
                }
            }
        }

        // ---- what the advisor said: every message we believe was sent must be on the page, and nothing else may be
        Map<String, Integer> onSite = new HashMap<>();
        for (ThreadMsg m : site) if ("advisor".equals(m.from())) onSite.merge(norm(m.text()), 1, Integer::sum);
        for (var r : rows) {
            if (!"out".equals(r.get("dir"))) continue;
            String status = (String) r.get("status");
            if (!status.equals("SENT") && !status.equals("LOST") && !status.equals("QUEUED")) continue;
            String text = norm((String) r.get("text"));
            int left = onSite.getOrDefault(text, 0);
            if (left > 0) {
                onSite.put(text, left - 1);
                if (status.equals("LOST")) { // it did arrive after all
                    messages.setStatus(s, (String) r.get("id"), "SENT", "found on the marketplace later");
                    issue(s.id(), "LATE_DELIVERY", (String) r.get("id"), "a message we marked lost is on the page", true);
                }
            } else if (status.equals("SENT") && Duration.between((Instant) r.get("ts"), now).toMillis() > settleMs) {
                String id = s.id() + "|NOT_ON_SITE|" + r.get("id");
                holding.add(id);
                if (settled(id, now)) {
                    messages.setStatus(s, (String) r.get("id"), "LOST", "the marketplace does not show this message");
                    issue(s.id(), "NOT_ON_SITE", (String) r.get("id"), "we believed \"" + r.get("text") + "\" was sent but the page does not show it", false);
                }
            }
        }
        for (var e : onSite.entrySet()) {
            if (e.getValue() <= 0) continue;
            String id = s.id() + "|EXTERNAL_MESSAGE|" + e.getKey().hashCode();
            holding.add(id);
            if (settled(id, now)) issue(s.id(), "EXTERNAL_MESSAGE", Integer.toHexString(e.getKey().hashCode()),
                    "the page shows an advisor message we did not send: \"" + e.getKey() + "\" (someone typed in the account directly?)", false);
        }
        forgetExcept(s.id(), holding);
    }

    // ---------------------------------------------------------------- snapshot

    public void onSnapshot(String accountId, List<SiteRequest> requests, List<SiteChat> chats) {
        Instant now = clock.instant();
        Set<String> holding = new HashSet<>();
        Set<String> requestExts = new HashSet<>();
        Set<String> chatExts = new HashSet<>();
        requests.forEach(r -> requestExts.add(r.ext()));
        chats.forEach(c -> chatExts.add(c.ext()));

        // a request the page shows and we never heard of
        for (SiteRequest r : requests) {
            if (repo.findLatest(accountId, r.ext()).isPresent()) continue;
            String id = "snap|MISSED_OFFER|" + r.ext();
            holding.add(id);
            if (settled(id, now)) {
                sessions.offer(accountId, r.ext(), r.name(), r.hint());
                issue(null, "MISSED_OFFER", r.ext(), "the page showed request " + r.ext() + " that we never received; offered it now", true);
            }
        }
        // a request we still offer that the page no longer has anywhere
        for (Sess s : repo.byState("OFFERED")) {
            if (!s.accountId().equals(accountId) || requestExts.contains(s.externalId()) || chatExts.contains(s.externalId())) continue;
            if (Duration.between(s.offeredAt(), now).toMillis() < settleMs) continue;
            String id = "snap|STALE_OFFER|" + s.id();
            holding.add(id);
            if (settled(id, now)) {
                sessions.expireOffer(s.id());
                issue(s.id(), "STALE_OFFER", s.id(), "we offered a request the page no longer shows; withdrawn", true);
            }
        }
        // a chat we think is running that the page shows as finished
        for (Sess s : repo.byState("ACTIVE")) {
            if (!s.accountId().equals(accountId)) continue;
            SiteChat c = chats.stream().filter(x -> x.ext().equals(s.externalId())).findFirst().orElse(null);
            if (c != null && "ended".equals(c.state())) {
                String id = "snap|SITE_ENDED|" + s.id();
                holding.add(id);
                if (settled(id, now)) {
                    sessions.clientEnded(accountId, s.externalId());
                    issue(s.id(), "SITE_ENDED_UNNOTIFIED", s.id(), "the page shows this chat as finished but we were never told; closed it", true);
                }
            } else if (c == null && !requestExts.contains(s.externalId()) && s.startedAt() != null
                    && Duration.between(s.startedAt(), now).toMillis() > settleMs * 2) {
                String id = "snap|CHAT_MISSING|" + s.id();
                holding.add(id);
                if (settled(id, now)) issue(s.id(), "CHAT_MISSING_ON_SITE", s.id(), "we run a chat the page does not show at all", false);
            }
        }
        forgetExcept("snap", holding);
    }

    // ----------------------------------------------------------------- helpers

    /** True once the same difference has been seen for at least the settle time (messages in flight are not differences). */
    private boolean settled(String key, Instant now) {
        Instant first = firstSeen.computeIfAbsent(key, k -> now);
        return Duration.between(first, now).toMillis() >= settleMs;
    }

    private void forgetExcept(String prefix, Set<String> holding) {
        firstSeen.keySet().removeIf(k -> k.startsWith(prefix + "|") && !holding.contains(k));
    }

    private static String norm(String t) { return t == null ? "" : t.trim().replaceAll("\\s+", " "); }

    private void issue(String sessionId, String kind, String ref, String detail, boolean repaired) {
        try {
            jdbc.sql("INSERT INTO integrity_issue (session_id, kind, detail, ref, created_at, repaired) VALUES (?,?,?,?,?,?)")
                    .params(sessionId, kind, detail.length() > 380 ? detail.substring(0, 380) : detail, ref, Timestamp.from(clock.instant()), repaired).update();
        } catch (DuplicateKeyException known) {
            return; // already on record
        }
        log.warn("integrity: {} {} - {}", kind, sessionId, detail);
        events.append("integrity_issue", EventStore.ADMIN, sessionId, Map.of("kind", kind, "detail", detail, "repaired", repaired));
    }

    public List<Map<String, Object>> issues(int limit) {
        return jdbc.sql("SELECT * FROM integrity_issue ORDER BY id DESC LIMIT " + Math.max(1, Math.min(limit, 500))).query((rs, i) -> {
            Map<String, Object> m = new java.util.LinkedHashMap<>();
            m.put("id", rs.getLong("id"));
            m.put("sessionId", rs.getString("session_id"));
            m.put("kind", rs.getString("kind"));
            m.put("detail", rs.getString("detail"));
            m.put("repaired", rs.getBoolean("repaired"));
            m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
            return m;
        }).list();
    }
}
