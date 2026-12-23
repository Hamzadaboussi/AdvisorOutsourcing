package com.advisor.platform.api;

import com.advisor.platform.core.AiRunner;
import com.advisor.platform.core.AuthService;
import com.advisor.platform.core.MessageService;
import com.advisor.platform.core.PresenceService;
import com.advisor.platform.core.Principal;
import com.advisor.platform.store.EventStore;
import com.advisor.platform.store.Sess;
import com.advisor.platform.store.SessionRepo;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Clock;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** What an advisor's own app needs at start-up, before the live socket takes over. */
@RestController
@RequestMapping("/me")
public class MeController {
    private final SessionRepo sessions;
    private final MessageService messages;
    private final PresenceService presence;
    private final EventStore events;
    private final JdbcClient jdbc;
    private final Clock clock;
    private final AiRunner ai;

    public MeController(SessionRepo sessions, MessageService messages, PresenceService presence, EventStore events,
                        JdbcClient jdbc, Clock clock, AiRunner ai) {
        this.ai = ai;
        this.sessions = sessions;
        this.messages = messages;
        this.presence = presence;
        this.events = events;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** The last seq is read first: anything that happens while this answer is built is replayed over the socket. */
    @GetMapping("/state")
    public Map<String, Object> state(HttpServletRequest req) {
        Principal me = (Principal) req.getAttribute("principal");
        long lastSeq = events.lastSeq();
        List<Map<String, Object>> mine = new ArrayList<>();
        List<Map<String, Object>> offers = new ArrayList<>();
        for (Sess s : sessions.byState("ACTIVE", "OVER", "OFFERED")) {
            if ("OFFERED".equals(s.state())) {
                if (s.offerExpiresAt().isAfter(clock.instant())) offers.add(offer(s));
            } else if (me.id().equals(s.advisorId())) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("sessionId", s.id());
                m.put("clientName", s.clientName());
                m.put("market", sessions.market(s.accountId()));
                m.put("channel", sessions.channelOf(s.accountId()));
                m.put("state", s.state());
                m.put("startedAt", String.valueOf(s.startedAt()));
                m.put("endAt", String.valueOf(s.endAt()));
                m.put("packMs", s.packMs());
                m.put("overReason", s.overReason());
                m.put("messages", messages.transcript(s.id()));
                mine.add(m);
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("advisorId", me.id());
        out.put("name", me.name());
        out.put("lastSeq", lastSeq);
        out.put("serverTime", clock.instant().toString());
        out.put("presence", presence.effective(me.id()));
        out.put("sessions", mine);
        out.put("offers", presence.effective(me.id()).equals("ONLINE") ? offers : List.of());
        return out;
    }

    private Map<String, Object> offer(Sess s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("sessionId", s.id());
        m.put("clientName", s.clientName());
        m.put("market", sessions.market(s.accountId()));
        m.put("clientHint", s.clientHint() == null ? "" : s.clientHint());
        m.put("offerExpiresAt", s.offerExpiresAt().toString());
        return m;
    }

    @GetMapping("/ai-instructions")
    public List<Map<String, Object>> ai() {
        return jdbc.sql("SELECT a.kind, a.version, a.content FROM ai_instruction a "
                        + "WHERE a.version = (SELECT MAX(version) FROM ai_instruction b WHERE b.kind = a.kind) ORDER BY a.kind")
                .query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("kind", rs.getString("kind"));
                    m.put("version", rs.getInt("version"));
                    m.put("content", rs.getString("content"));
                    return m;
                }).list();
    }

    @GetMapping("/ai/status")
    public Map<String, Object> aiStatus() {
        return Map.of("available", ai.available(), "model", ai.model());
    }

    /** The coach and the studio send their prompt here; the server runs it on Claude. */
    @PostMapping("/ai/stream")
    public ResponseEntity<org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody> aiStream(HttpServletRequest req, @RequestBody Map<String, String> body) {
        Principal me = (Principal) req.getAttribute("principal");
        if (!ai.available()) return ResponseEntity.status(503).build();
        boolean fast = "fast".equals(body.get("model"));
        String prompt = body.get("prompt");
        org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody out = os -> {
            try {
                ai.stream(me.id(), prompt, fast, d -> {
                    try {
                        os.write(("data: " + new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(d) + "\n\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        os.flush();
                    } catch (java.io.IOException e) { throw new java.io.UncheckedIOException(e); }
                });
                os.write("event: done\ndata: 1\n\n".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            } catch (AiRunner.AiException e) {
                os.write(("event: error\ndata: " + e.status + "\n\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
            } catch (java.io.UncheckedIOException e) { /* the browser went away */ }
            os.flush();
        };
        return ResponseEntity.ok().header("Content-Type", "text/event-stream; charset=utf-8").header("Cache-Control", "no-cache").header("X-Accel-Buffering", "no").body(out);
    }

    /** The advisor app reports what the automatic accept and reply did, for the audit. */
    @PostMapping("/ai/audit")
    public Map<String, Object> aiLog(HttpServletRequest req, @RequestBody Map<String, Object> body) {
        Principal me = (Principal) req.getAttribute("principal");
        Object ms = body.get("ms");
        record(me.id(), str(body.get("sessionId"), 40), "APP", str(body.get("kind"), 40), str(body.get("level"), 8), ms instanceof Number n ? n.intValue() : null, str(body.get("detail"), 1500));
        return Map.of("ok", true);
    }

    private static String str(Object o, int max) {
        if (o == null) return null;
        String t = String.valueOf(o);
        return t.length() > max ? t.substring(0, max) : t;
    }

    /** Never lets a logging problem break a chat. */
    private void record(String advisorId, String sessionId, String source, String kind, String level, Integer ms, String detail) {
        try {
            jdbc.sql("INSERT INTO ai_event (ts, advisor_id, session_id, source, kind, level, ms, detail) VALUES (:ts, :a, :s, :src, :k, :l, :ms, :d)")
                    .param("ts", java.sql.Timestamp.from(clock.instant())).param("a", advisorId).param("s", sessionId).param("src", source)
                    .param("k", kind == null ? "note" : kind).param("l", level == null ? "INFO" : level).param("ms", ms).param("d", detail).update();
        } catch (RuntimeException e) { /* the audit is best effort */ }
    }

    @PostMapping("/ai/complete")
    public ResponseEntity<Map<String, Object>> aiComplete(HttpServletRequest req, @RequestBody Map<String, String> body) {
        Principal me = (Principal) req.getAttribute("principal");
        long t0 = System.currentTimeMillis();
        String purpose = String.valueOf(body.get("purpose")), sid = body.get("sessionId");
        int chars = body.get("prompt") == null ? 0 : body.get("prompt").length();
        if ("auto".equals(body.get("purpose"))) { // the automatic reply may only run for a session on the simulated marketplace
            var sess = body.get("sessionId") == null ? java.util.Optional.<Sess>empty() : sessions.get(body.get("sessionId"));
            if (sess.isEmpty() || !me.id().equals(sess.get().advisorId())
                    || !MessageService.AUTO_CHANNEL.equals(sessions.channelOf(sess.get().accountId()))) {
                return ResponseEntity.status(403).body(Map.of("error", "Automatic replies are only allowed on the simulated marketplace."));
            }
        }
        try {
            String text = ai.complete(me.id(), body.get("prompt"), "fast".equals(body.get("model")));
            record(me.id(), sid, "SERVER", "ai_call", "INFO", (int) (System.currentTimeMillis() - t0), purpose + " ok, prompt " + chars + " chars, answer " + text.length() + " chars");
            return ResponseEntity.ok(Map.of("text", text));
        } catch (AiRunner.AiException e) {
            record(me.id(), sid, "SERVER", "ai_call", e.status == 429 || e.status == 503 ? "WARN" : "ERROR", (int) (System.currentTimeMillis() - t0), purpose + " failed " + e.status + ": " + e.getMessage() + ", prompt " + chars + " chars");
            return ResponseEntity.status(e.status).body(Map.of("error", e.getMessage()));
        }
    }
}
