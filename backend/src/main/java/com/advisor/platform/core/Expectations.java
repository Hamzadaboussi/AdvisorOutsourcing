package com.advisor.platform.core;

import com.advisor.platform.store.EventStore;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Service;

/**
 * "Did it really happen?" for every action. An expectation names the outcome, the deadline, and what to do
 * when the deadline passes. Confirmed ones are kept as proof, failed ones are alerted to the admin.
 */
@Service
public class Expectations {
    private static final Logger log = LoggerFactory.getLogger(Expectations.class);

    private record Pending(long id, String kind, String key, String sessionId, Instant deadline, Runnable onFail) {}

    private final JdbcClient jdbc;
    private final EventStore events;
    private final Clock clock;
    private final ScheduledThreadPoolExecutor scheduler;
    private final Map<String, Pending> pending = new ConcurrentHashMap<>();

    public Expectations(JdbcClient jdbc, EventStore events, Clock clock, ScheduledThreadPoolExecutor scheduler) {
        this.jdbc = jdbc;
        this.events = events;
        this.clock = clock;
        this.scheduler = scheduler;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        // what was waiting when the process died can no longer be judged
        jdbc.sql("UPDATE expectation SET status = 'LOST', resolved_at = ?, detail = 'process restarted while waiting' WHERE status = 'PENDING'")
                .param(Timestamp.from(clock.instant())).update();
        scheduler.scheduleWithFixedDelay(this::sweep, 200, 200, TimeUnit.MILLISECONDS);
    }

    public void expect(String kind, String key, String sessionId, String advisorId, long ms, Runnable onFail) {
        Instant now = clock.instant();
        Instant deadline = now.plusMillis(ms);
        long id = insert(kind, key, sessionId, advisorId, now, deadline, "PENDING", null);
        pending.put(kind + "|" + key, new Pending(id, kind, key, sessionId, deadline, onFail));
    }

    /** The expected outcome was observed. Returns false when nothing was waiting for it. */
    public boolean fulfil(String kind, String key, String detail) {
        Pending p = pending.remove(kind + "|" + key);
        if (p == null) {
            // it was reported as failed, but the proof arrived afterwards (an advisor who was offline came back)
            int late = jdbc.sql("UPDATE expectation SET status = 'LATE', resolved_at = ?, detail = ? WHERE kind = ? AND key_ = ? AND status = 'FAILED'")
                    .params(Timestamp.from(clock.instant()), "confirmed after the deadline: " + detail, kind, key).update();
            return late > 0;
        }
        jdbc.sql("UPDATE expectation SET status = 'CONFIRMED', resolved_at = ?, detail = ? WHERE id = ? AND status = 'PENDING'")
                .params(Timestamp.from(clock.instant()), detail, p.id()).update();
        return true;
    }

    public boolean isPending(String kind, String key) { return pending.containsKey(kind + "|" + key); }

    /** An outcome that was proven at once (for example a send the channel confirmed). */
    public void confirmed(String kind, String key, String sessionId, String detail) {
        Instant now = clock.instant();
        insert(kind, key, sessionId, null, now, null, "CONFIRMED", detail);
    }

    /** Something that is not a failure of ours but that the admin should be able to see. */
    public void warn(String kind, String key, String sessionId, String detail) {
        insert(kind, key, sessionId, null, clock.instant(), null, "WARN", detail);
        events.append("assertion_warning", EventStore.ADMIN, sessionId, Map.of("kind", kind, "key", key, "detail", detail == null ? "" : detail));
    }

    /** Nobody could have confirmed it right now (the advisor is offline); it is shown when they return. Not an alert. */
    public void deferred(String kind, String key, String sessionId, String detail) {
        insert(kind, key, sessionId, null, clock.instant(), null, "DEFERRED", detail);
    }

    public void failNow(String kind, String key, String sessionId, String detail) {
        insert(kind, key, sessionId, null, clock.instant(), null, "FAILED", detail);
        events.append("assertion_failed", EventStore.ADMIN, sessionId, Map.of("kind", kind, "key", key, "detail", detail == null ? "" : detail));
    }

    void sweep() {
        Instant now = clock.instant();
        for (Pending p : pending.values()) {
            if (p.deadline().isAfter(now)) continue;
            if (pending.remove(p.kind() + "|" + p.key(), p)) {
                jdbc.sql("UPDATE expectation SET status = 'FAILED', resolved_at = ?, detail = 'deadline passed' WHERE id = ? AND status = 'PENDING'")
                        .params(Timestamp.from(now), p.id()).update();
                events.append("assertion_failed", EventStore.ADMIN, p.sessionId(),
                        Map.of("kind", p.kind(), "key", p.key(), "detail", "deadline passed"));
                log.warn("assertion failed: {} {}", p.kind(), p.key());
                try {
                    if (p.onFail() != null) p.onFail().run();
                } catch (Exception e) {
                    log.error("recovery after failed assertion {} {} failed", p.kind(), p.key(), e);
                }
            }
        }
    }

    private long insert(String kind, String key, String sessionId, String advisorId, Instant at, Instant deadline, String status, String detail) {
        KeyHolder kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO expectation (kind, key_, session_id, advisor_id, created_at, deadline_at, resolved_at, status, detail) VALUES (?,?,?,?,?,?,?,?,?)")
                .params(kind, key, sessionId, advisorId, Timestamp.from(at), deadline == null ? null : Timestamp.from(deadline),
                        "PENDING".equals(status) ? null : Timestamp.from(at), status, detail)
                .update(kh, "id");
        return kh.getKey().longValue();
    }

    // ------------------------------------------------------------------ views

    public List<Map<String, Object>> list(String status, int limit) {
        String where = status == null || status.isBlank() ? "" : "WHERE status = ? ";
        var spec = jdbc.sql("SELECT * FROM expectation " + where + "ORDER BY id DESC LIMIT " + Math.max(1, Math.min(limit, 500)));
        if (!where.isEmpty()) spec = spec.param(status);
        return spec.query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getLong("id"));
            m.put("kind", rs.getString("kind"));
            m.put("key", rs.getString("key_"));
            m.put("sessionId", rs.getString("session_id"));
            m.put("status", rs.getString("status"));
            m.put("detail", rs.getString("detail"));
            m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
            return m;
        }).list();
    }

    public Map<String, Object> summary() {
        Map<String, Object> out = new LinkedHashMap<>();
        jdbc.sql("SELECT kind, status, COUNT(*) FROM expectation GROUP BY kind, status ORDER BY kind, status").query((rs, i) -> {
            @SuppressWarnings("unchecked")
            Map<String, Object> k = (Map<String, Object>) out.computeIfAbsent(rs.getString(1), x -> new LinkedHashMap<String, Object>());
            k.put(rs.getString(2), rs.getLong(3));
            return null;
        }).list();
        return out;
    }

    public long count(String kind, String status) {
        return jdbc.sql("SELECT COUNT(*) FROM expectation WHERE kind = ? AND status = ?").params(kind, status).query(Long.class).single();
    }
}
