package com.advisor.platform.api;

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
import org.springframework.web.bind.annotation.GetMapping;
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

    public MeController(SessionRepo sessions, MessageService messages, PresenceService presence, EventStore events,
                        JdbcClient jdbc, Clock clock) {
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
}
