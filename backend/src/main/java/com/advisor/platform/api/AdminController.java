package com.advisor.platform.api;

import com.advisor.platform.adapter.AdapterRegistry;
import com.advisor.platform.core.AuthService;
import com.advisor.platform.core.CommandException;
import com.advisor.platform.core.MessageService;
import com.advisor.platform.core.PresenceService;
import com.advisor.platform.core.Principal;
import com.advisor.platform.core.SessionService;
import com.advisor.platform.store.EventStore;
import com.advisor.platform.store.Sess;
import com.advisor.platform.store.SessionRepo;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class AdminController {
    private final JdbcClient jdbc;
    private final AuthService auth;
    private final SessionRepo sessions;
    private final SessionService sessionService;
    private final MessageService messages;
    private final PresenceService presence;
    private final AdapterRegistry adapters;
    private final EventStore events;
    private final ObjectMapper om;
    private final Clock clock;

    public AdminController(JdbcClient jdbc, AuthService auth, SessionRepo sessions, SessionService sessionService,
                           MessageService messages, PresenceService presence, AdapterRegistry adapters,
                           EventStore events, ObjectMapper om, Clock clock) {
        this.jdbc = jdbc;
        this.auth = auth;
        this.sessions = sessions;
        this.sessionService = sessionService;
        this.messages = messages;
        this.presence = presence;
        this.adapters = adapters;
        this.events = events;
        this.om = om;
        this.clock = clock;
    }

    // --------------------------------------------------------------- advisors

    @GetMapping("/advisors")
    public List<Map<String, Object>> advisors() {
        Map<String, String> live = presence.snapshot();
        return jdbc.sql("SELECT id, name, role FROM advisor ORDER BY id").query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            String id = rs.getString("id");
            m.put("id", id);
            m.put("name", rs.getString("name"));
            m.put("role", rs.getString("role"));
            m.put("presence", live.getOrDefault(id, "OFFLINE"));
            m.put("activeSessions", sessions.activeCount(id));
            return m;
        }).list();
    }

    @PostMapping("/advisors")
    public Map<String, Object> createAdvisor(@RequestBody Map<String, String> body) {
        String name = body.getOrDefault("name", "").trim();
        if (name.isEmpty()) throw new CommandException("BAD_REQUEST", "name is required");
        Principal p = auth.createAdvisor(name);
        return Map.of("id", p.id(), "name", p.name(), "token", auth.tokenOf(p.id()));
    }

    @GetMapping("/presence")
    public Map<String, String> presence() { return presence.snapshot(); }

    @GetMapping("/channels")
    public Map<String, String> channels() {
        Map<String, String> m = new LinkedHashMap<>();
        adapters.snapshot().forEach((k, v) -> m.put(k, v.name()));
        return m;
    }

    // ------------------------------------------------------------------ gates

    @GetMapping("/gates")
    public List<Map<String, Object>> gates() {
        return jdbc.sql("SELECT id, ord, enabled, params FROM gate ORDER BY ord").query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getString("id"));
            m.put("order", rs.getInt("ord"));
            m.put("enabled", rs.getBoolean("enabled"));
            try {
                m.put("params", om.readTree(rs.getString("params")));
            } catch (Exception e) {
                m.put("params", Map.of());
            }
            return m;
        }).list();
    }

    @PutMapping("/gates/{id}")
    public Map<String, Object> updateGate(@PathVariable String id, @RequestBody JsonNode body) {
        int n;
        if (body.has("params")) {
            n = jdbc.sql("UPDATE gate SET enabled = ?, params = ? WHERE id = ?")
                    .params(body.path("enabled").asBoolean(true), body.get("params").toString(), id).update();
        } else {
            n = jdbc.sql("UPDATE gate SET enabled = ? WHERE id = ?").params(body.path("enabled").asBoolean(true), id).update();
        }
        if (n == 0) throw new CommandException("NOT_FOUND", "Unknown gate.");
        events.append("config_changed", EventStore.ALL, null, Map.of("kind", "rules", "version", clock.millis()));
        return Map.of("ok", true);
    }

    // -------------------------------------------------------- AI instructions

    @GetMapping("/ai-instructions")
    public List<Map<String, Object>> aiInstructions() {
        return jdbc.sql("SELECT a.kind, a.version, a.content, a.created_at FROM ai_instruction a "
                        + "WHERE a.version = (SELECT MAX(version) FROM ai_instruction b WHERE b.kind = a.kind) ORDER BY a.kind")
                .query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("kind", rs.getString("kind"));
                    m.put("version", rs.getInt("version"));
                    m.put("content", rs.getString("content"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    return m;
                }).list();
    }

    @GetMapping("/ai-instructions/{kind}/history")
    public List<Map<String, Object>> aiHistory(@PathVariable String kind) {
        return jdbc.sql("SELECT version, content, created_at FROM ai_instruction WHERE kind = ? ORDER BY version DESC")
                .param(kind).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("version", rs.getInt("version"));
                    m.put("content", rs.getString("content"));
                    m.put("createdAt", rs.getTimestamp("created_at").toInstant().toString());
                    return m;
                }).list();
    }

    @PutMapping("/ai-instructions/{kind}")
    public Map<String, Object> putAi(@PathVariable String kind, @RequestBody Map<String, String> body) {
        String content = body.get("content");
        if (content == null || content.isBlank()) throw new CommandException("BAD_REQUEST", "content is required");
        int next = jdbc.sql("SELECT COALESCE(MAX(version), 0) + 1 FROM ai_instruction WHERE kind = ?").param(kind)
                .query(Integer.class).single();
        jdbc.sql("INSERT INTO ai_instruction (kind, version, content, created_at) VALUES (?,?,?,?)")
                .params(kind, next, content, Timestamp.from(clock.instant())).update();
        events.append("config_changed", EventStore.ALL, null, Map.of("kind", "ai_instructions", "version", next, "name", kind));
        return Map.of("kind", kind, "version", next);
    }

    // --------------------------------------------------------------- sessions

    @GetMapping("/sessions")
    public List<Sess> sessions(@RequestParam(defaultValue = "100") int limit) { return sessions.recent(limit); }

    @GetMapping("/sessions/{id}")
    public Map<String, Object> session(@PathVariable String id) {
        Sess s = sessions.get(id).orElseThrow(() -> new CommandException("NOT_FOUND", "Unknown session."));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("session", s);
        m.put("messages", messages.transcript(id));
        m.put("note", jdbc.sql("SELECT body, mood, ts FROM note WHERE session_id = ?").param(id)
                .query((rs, i) -> Map.of("text", rs.getString(1), "mood", String.valueOf(rs.getString(2)), "ts", rs.getTimestamp(3).toInstant().toString()))
                .optional().orElse(null));
        return m;
    }

    @PostMapping("/sessions/{id}/takeover")
    public Map<String, Object> takeover(@PathVariable String id, @RequestBody Map<String, String> body) {
        sessionService.takeover(id, body.get("advisorId"));
        return Map.of("ok", true);
    }

    // ---------------------------------------------------------------- metrics

    @GetMapping("/metrics")
    public Map<String, Object> metrics() {
        Map<String, Object> m = new LinkedHashMap<>();
        Map<String, Integer> byState = new LinkedHashMap<>();
        jdbc.sql("SELECT state, COUNT(*) FROM session GROUP BY state").query((rs, i) -> {
            byState.put(rs.getString(1), rs.getInt(2));
            return null;
        }).list();
        m.put("sessionsByState", byState);
        List<Double> firstReplies = jdbc.sql("SELECT s.started_at, MIN(mo.ts) FROM session s JOIN message mo ON mo.session_id = s.id "
                        + "WHERE mo.direction = 'out' AND s.started_at IS NOT NULL GROUP BY s.id, s.started_at")
                .query((rs, i) -> (rs.getTimestamp(2).getTime() - rs.getTimestamp(1).getTime()) / 1000.0).list();
        Double avgFirstReplySec = firstReplies.isEmpty() ? null
                : firstReplies.stream().mapToDouble(Double::doubleValue).average().orElse(0);
        m.put("avgFirstReplySeconds", avgFirstReplySec);
        m.put("channels", channels());
        m.put("presence", presence.snapshot());
        m.put("lastSeq", events.lastSeq());
        return m;
    }
}
