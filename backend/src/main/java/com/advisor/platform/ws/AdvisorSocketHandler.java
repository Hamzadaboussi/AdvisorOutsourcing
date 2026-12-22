package com.advisor.platform.ws;

import com.advisor.platform.core.CommandException;
import com.advisor.platform.core.Expectations;
import com.advisor.platform.core.MessageService;
import com.advisor.platform.core.Principal;
import com.advisor.platform.core.PresenceService;
import com.advisor.platform.core.SessionService;
import com.advisor.platform.store.EventStore;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

@Component
public class AdvisorSocketHandler extends TextWebSocketHandler {
    private static final Logger log = LoggerFactory.getLogger(AdvisorSocketHandler.class);

    private final SocketHub hub;
    private final EventStore events;
    private final PresenceService presence;
    private final SessionService sessions;
    private final MessageService messages;
    private final ObjectMapper om;
    private final Expectations expectations;

    public AdvisorSocketHandler(SocketHub hub, EventStore events, PresenceService presence, SessionService sessions,
                                MessageService messages, ObjectMapper om, Expectations expectations) {
        this.expectations = expectations;
        this.hub = hub;
        this.events = events;
        this.presence = presence;
        this.sessions = sessions;
        this.messages = messages;
        this.om = om;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession s) {
        Principal who = (Principal) s.getAttributes().get("principal");
        long since = (long) s.getAttributes().getOrDefault("since", 0L);
        if (since < 0) since = events.lastSeq(); // since=-1 means "live only, no history"
        SocketHub.Conn c = hub.register(s, who);
        Map<String, Object> hello = new LinkedHashMap<>();
        hello.put("type", "hello");
        hello.put("advisorId", who.id());
        hello.put("name", who.name());
        hello.put("role", who.role());
        hello.put("serverTime", java.time.Instant.now().toString());
        hello.put("lastSeq", events.lastSeq());
        hub.sendRaw(c, hello);
        if (!who.admin()) presence.connected(who.id());
        hub.replayThenLive(c, since);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession s, CloseStatus status) {
        SocketHub.Conn c = hub.find(s);
        hub.remove(s);
        if (c != null && !c.who().admin()) presence.disconnected(c.who().id());
    }

    @Override
    protected void handleTextMessage(WebSocketSession s, TextMessage message) {
        SocketHub.Conn c = hub.find(s);
        if (c == null) return;
        Principal who = c.who();
        String id = null;
        try {
            JsonNode n = om.readTree(message.getPayload());
            id = n.path("id").asText(null);
            Map<String, Object> data = dispatch(who, n);
            ack(c, id, true, data, null, null, null);
        } catch (CommandException e) {
            ack(c, id, false, null, e.code(), e.getMessage(), e.extra());
        } catch (Exception e) {
            log.error("command failed", e);
            ack(c, id, false, null, "INTERNAL", "Something went wrong on the server.", null);
        }
    }

    private Map<String, Object> dispatch(Principal who, JsonNode n) {
        String cmd = n.path("cmd").asText("");
        if (who.admin() && !cmd.equals("ping") && !cmd.equals("takeover")) {
            throw new CommandException("FORBIDDEN", "Admins use the REST API and the takeover command.");
        }
        switch (cmd) {
            case "ping":
                return Map.of();
            case "ack": { // the advisor's screen confirms it displayed something
                String what = n.path("kind").asText();
                String ref = n.path("ref").asText(); // not "id": that is the command's own id
                if (what.equals("offer")) expectations.fulfil("OFFER_SEEN", ref, "shown to " + who.id());
                else if (what.equals("message")) expectations.fulfil("MSG_SEEN", ref, "shown to " + who.id());
                return Map.of();
            }
            case "set_presence":
                presence.set(who.id(), n.path("state").asText());
                return Map.of("state", presence.effective(who.id()));
            case "claim":
                return sessions.claim(who.id(), n.path("sessionId").asText());
            case "send_message":
                return messages.send(who.id(), n.path("sessionId").asText(), n.path("text").asText(""), n.path("clientMsgId").asText(null), n.path("source").asText("HUMAN"));
            case "typing":
                messages.typing(who.id(), n.path("sessionId").asText(), n.path("typing").asBoolean());
                return Map.of();
            case "hang_up":
                sessions.hangUp(who.id(), n.path("sessionId").asText());
                return Map.of();
            case "save_note":
                String noteId = sessions.saveNote(who.id(), n.path("sessionId").asText(), n.path("text").asText(""), n.path("mood").asText(null));
                return Map.of("noteId", noteId);
            case "alert_supervisor":
                sessions.alertSupervisor(who.id(), n.path("sessionId").asText(), n.path("reason").asText(""));
                return Map.of();
            case "takeover":
                sessions.takeover(n.path("sessionId").asText(), n.path("toAdvisorId").asText());
                return Map.of();
            default:
                throw new CommandException("UNKNOWN_COMMAND", "Unknown command: " + cmd);
        }
    }

    private void ack(SocketHub.Conn c, String id, boolean ok, Map<String, Object> data, String error, String message, String extra) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ack", id);
        m.put("ok", ok);
        if (data != null && !data.isEmpty()) m.put("data", data);
        if (error != null) m.put("error", error);
        if (message != null) m.put("message", message);
        if (extra != null) m.put("extra", extra);
        hub.sendRaw(c, m);
    }
}
