package com.advisor.platform.store;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Service;

/** Append-only event log. Every state change a client may care about goes through here. */
@Service
public class EventStore {

    public record Event(long seq, Instant ts, String type, String audience, String sessionId, Map<String, Object> payload) {}

    /** Published after an event is stored; the WebSocket hub listens to this. */
    public record Appended(Event event) {}

    public static final String ALL = "*";
    public static final String ADMIN = "admin";

    public static String advisor(String advisorId) { return "advisor:" + advisorId; }

    private final JdbcClient jdbc;
    private final ObjectMapper om;
    private final Clock clock;
    private final ApplicationEventPublisher publisher;

    public EventStore(JdbcClient jdbc, ObjectMapper om, Clock clock, ApplicationEventPublisher publisher) {
        this.jdbc = jdbc;
        this.om = om;
        this.clock = clock;
        this.publisher = publisher;
    }

    public Event append(String type, String audience, String sessionId, Map<String, Object> payload) {
        Instant now = clock.instant();
        String json;
        try {
            json = om.writeValueAsString(payload);
        } catch (Exception e) {
            throw new IllegalStateException("event payload not serializable", e);
        }
        KeyHolder kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO event (ts, type, audience, session_id, payload) VALUES (?,?,?,?,?)")
                .params(Timestamp.from(now), type, audience, sessionId, json)
                .update(kh, "seq");
        long seq = kh.getKey().longValue();
        Event e = new Event(seq, now, type, audience, sessionId, payload);
        publisher.publishEvent(new Appended(e));
        return e;
    }

    /** Events a caller may see: everything for admins, the broadcast and own events for advisors. */
    public List<Event> since(long seq, boolean admin, String advisorId) {
        var spec = admin
                ? jdbc.sql("SELECT * FROM event WHERE seq > ? ORDER BY seq LIMIT 5000").param(seq)
                : jdbc.sql("SELECT * FROM event WHERE seq > ? AND (audience = '*' OR audience = ?) ORDER BY seq LIMIT 5000")
                        .param(seq).param(advisor(advisorId));
        return spec.query((rs, i) -> {
            try {
                Map<String, Object> payload = om.readValue(rs.getString("payload"), new TypeReference<>() {});
                return new Event(rs.getLong("seq"), rs.getTimestamp("ts").toInstant(), rs.getString("type"),
                        rs.getString("audience"), rs.getString("session_id"), payload);
            } catch (Exception ex) {
                throw new IllegalStateException(ex);
            }
        }).list();
    }

    public long lastSeq() {
        Long v = jdbc.sql("SELECT MAX(seq) FROM event").query(Long.class).single();
        return v == null ? 0 : v;
    }
}
