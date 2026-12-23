package com.advisor.platform.api;

import com.advisor.platform.core.Principal;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * What an advisor remembers about a client between sessions: a recap when the chat opens, the notes saved after it,
 * what was told to the client, a reminder, and the log of what the AI showed. All of it private to that advisor.
 */
@RestController
@RequestMapping("/me")
public class MemoryController {
    private final JdbcClient jdbc;
    private final Clock clock;

    public MemoryController(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    private String clientId(String name) {
        return jdbc.sql("SELECT id FROM client WHERE name_key = ? ORDER BY created_at LIMIT 1").param(name.trim().toLowerCase()).query(String.class).optional().orElse(null);
    }

    private static String cut(Object v, int max) {
        String t = v == null ? "" : String.valueOf(v).trim();
        return t.length() > max ? t.substring(0, max) : t;
    }

    private boolean owns(String advisorId, String sessionId) {
        return jdbc.sql("SELECT COUNT(*) FROM session WHERE id = ? AND advisor_id = ?").params(sessionId, advisorId).query(Integer.class).single() > 0;
    }

    /** Shown when a chat opens: the last session, what the advisor said, what to ask about. Empty for a new client. */
    @GetMapping("/clients/{name}/recap")
    public Map<String, Object> recap(HttpServletRequest req, @PathVariable String name) {
        Principal me = (Principal) req.getAttribute("principal");
        String cid = clientId(name);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("consent", false);
        out.put("last", null);
        out.put("told", List.of());
        out.put("ask", null);
        if (cid == null) return out;
        out.put("consent", jdbc.sql("SELECT COUNT(*) FROM client_consent WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).query(Integer.class).single() > 0);
        var last = jdbc.sql("SELECT n.body, n.mood, s.started_at FROM note n JOIN session s ON s.id = n.session_id "
                        + "WHERE s.advisor_id = ? AND s.client_id = ? ORDER BY s.started_at DESC, n.ts DESC LIMIT 1")
                .params(me.id(), cid).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("summary", rs.getString(1));
                    m.put("mood", rs.getString(2));
                    m.put("at", String.valueOf(rs.getTimestamp(3).toInstant()));
                    return m;
                }).optional();
        out.put("last", last.orElse(null));
        out.put("sessions", jdbc.sql("SELECT COUNT(*) FROM session WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).query(Integer.class).single());
        out.put("told", jdbc.sql("SELECT body, said_at FROM advice_given WHERE advisor_id = ? AND client_id = ? ORDER BY said_at DESC LIMIT 5").params(me.id(), cid)
                .query((rs, i) -> Map.<String, Object>of("body", rs.getString(1), "at", String.valueOf(rs.getTimestamp(2).toInstant()))).list());
        out.put("ask", jdbc.sql("SELECT body, due_at FROM client_reminder WHERE advisor_id = ? AND client_id = ? AND done_at IS NULL ORDER BY due_at LIMIT 1").params(me.id(), cid)
                .query((rs, i) -> Map.<String, Object>of("body", rs.getString(1), "dueAt", String.valueOf(rs.getTimestamp(2).toInstant()))).optional().orElse(null));
        return out;
    }

    @PostMapping("/clients/{name}/consent")
    public ResponseEntity<Map<String, Object>> consent(HttpServletRequest req, @PathVariable String name, @RequestBody Map<String, Object> body) {
        Principal me = (Principal) req.getAttribute("principal");
        String cid = clientId(name);
        if (cid == null) return ResponseEntity.status(404).body(Map.of("error", "unknown client"));
        jdbc.sql("DELETE FROM client_consent WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).update();
        if (Boolean.TRUE.equals(body.get("given"))) {
            jdbc.sql("INSERT INTO client_consent (advisor_id, client_id, notes_at) VALUES (?,?,?)").params(me.id(), cid, Timestamp.from(clock.instant())).update();
        }
        return ResponseEntity.ok(Map.of("consent", Boolean.TRUE.equals(body.get("given"))));
    }

    /** After the chat: the advisor's confirmed notes. Only what arrives here is stored, and only once the client agreed to notes. */
    @SuppressWarnings("unchecked")
    @Transactional
    @PostMapping("/clients/{name}/wrapup")
    public ResponseEntity<Map<String, Object>> wrapup(HttpServletRequest req, @PathVariable String name, @RequestBody Map<String, Object> body) {
        Principal me = (Principal) req.getAttribute("principal");
        String cid = clientId(name);
        String sid = String.valueOf(body.getOrDefault("sessionId", ""));
        if (cid == null || !owns(me.id(), sid)) return ResponseEntity.status(404).body(Map.of("error", "unknown session"));
        if (jdbc.sql("SELECT COUNT(*) FROM client_consent WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).query(Integer.class).single() == 0) {
            return ResponseEntity.status(409).body(Map.of("error", "The client has not agreed to notes."));
        }
        Instant now = clock.instant();
        List<Object> facts = (List<Object>) body.getOrDefault("facts", new ArrayList<>());
        List<Object> told = (List<Object>) body.getOrDefault("told", new ArrayList<>());
        if (facts.size() > 20 || told.size() > 20) return ResponseEntity.status(413).body(Map.of("error", "too much"));
        int pos = jdbc.sql("SELECT COALESCE(MAX(pos), -1) + 1 FROM client_fact WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).query(Integer.class).single();
        for (Object f : facts) {
            String t = cut(f, 400);
            if (!t.isEmpty()) jdbc.sql("INSERT INTO client_fact (advisor_id, client_id, pos, body) VALUES (?,?,?,?)").params(me.id(), cid, pos++, t).update();
        }
        for (Object a : told) {
            String t = cut(a, 400);
            if (!t.isEmpty()) jdbc.sql("INSERT INTO advice_given (advisor_id, client_id, session_id, body, said_at) VALUES (?,?,?,?,?)").params(me.id(), cid, sid, t, Timestamp.from(now)).update();
        }
        Object rem = body.get("reminder");
        if (rem instanceof Map<?, ?> r && !cut(r.get("text"), 400).isEmpty()) {
            Instant due;
            try { due = Instant.parse(String.valueOf(r.get("dueAt"))); } catch (Exception e) { due = now.plusSeconds(7L * 86400); }
            jdbc.sql("INSERT INTO client_reminder (advisor_id, client_id, body, due_at) VALUES (?,?,?,?)").params(me.id(), cid, cut(r.get("text"), 400), Timestamp.from(due)).update();
        }
        return ResponseEntity.ok(Map.of("saved", true));
    }

    /** The client asked to be forgotten, or the advisor wants a clean slate: everything kept about this client goes. */
    @Transactional
    @DeleteMapping("/clients/{name}/memory")
    public Map<String, Object> forget(HttpServletRequest req, @PathVariable String name) {
        Principal me = (Principal) req.getAttribute("principal");
        String cid = clientId(name);
        if (cid != null) {
            for (String t : new String[] {"advice_given", "client_reminder", "client_fact", "client_person", "client_file", "client_consent"}) {
                jdbc.sql("DELETE FROM " + t + " WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).update();
            }
        }
        return Map.of("deleted", true);
    }

    /** One row per hint, angle or care card shown, and what the advisor did with it. */
    @PostMapping("/ai/log")
    public ResponseEntity<Map<String, Object>> log(HttpServletRequest req, @RequestBody Map<String, Object> body) {
        Principal me = (Principal) req.getAttribute("principal");
        String sid = String.valueOf(body.getOrDefault("sessionId", ""));
        String kind = String.valueOf(body.getOrDefault("kind", ""));
        String outcome = String.valueOf(body.getOrDefault("outcome", "SHOWN"));
        if (!owns(me.id(), sid) || !List.of("HINT", "ANGLE", "CARE").contains(kind)
                || !List.of("SHOWN", "PICKED", "EDITED", "UNCHANGED", "DISMISSED").contains(outcome)) {
            return ResponseEntity.badRequest().body(Map.of("error", "bad log entry"));
        }
        Object lat = body.get("latencyMs");
        jdbc.sql("INSERT INTO suggestion_log (session_id, advisor_id, kind, move, shown_at, outcome, latency_ms) VALUES (?,?,?,?,?,?,?)")
                .params(sid, me.id(), kind, body.get("move") == null ? null : cut(body.get("move"), 40), Timestamp.from(clock.instant()), outcome, lat instanceof Number n ? n.intValue() : null).update();
        return ResponseEntity.ok(Map.of("logged", true));
    }
}
