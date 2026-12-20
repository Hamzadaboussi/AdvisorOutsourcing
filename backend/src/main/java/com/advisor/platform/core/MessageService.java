package com.advisor.platform.core;

import com.advisor.platform.adapter.AdapterHealth;
import com.advisor.platform.adapter.AdapterRegistry;
import com.advisor.platform.gate.GateChain;
import com.advisor.platform.gate.GateContext;
import com.advisor.platform.gate.GateResult;
import com.advisor.platform.store.EventStore;
import com.advisor.platform.store.Sess;
import com.advisor.platform.store.SessionRepo;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Messages in both directions. Outgoing ones pass the gates, are idempotent, and are held while the channel is down. */
@Service
public class MessageService {
    private static final Logger log = LoggerFactory.getLogger(MessageService.class);

    private final JdbcClient jdbc;
    private final SessionRepo sessions;
    private final EventStore events;
    private final GateChain gates;
    private final AdapterRegistry adapters;
    private final Clock clock;

    public MessageService(JdbcClient jdbc, SessionRepo sessions, EventStore events, GateChain gates,
                          AdapterRegistry adapters, Clock clock) {
        this.jdbc = jdbc;
        this.sessions = sessions;
        this.events = events;
        this.gates = gates;
        this.adapters = adapters;
        this.clock = clock;
    }

    // -------------------------------------------------------------- incoming

    public void clientMessage(String accountId, String externalId, String text, Instant clientTs) {
        Sess s = sessions.findOpen(accountId, externalId).orElse(null);
        if (s == null) {
            log.warn("message for unknown session {}/{} dropped", accountId, externalId);
            return;
        }
        String id = "m-" + UUID.randomUUID().toString().substring(0, 8);
        jdbc.sql("INSERT INTO message (id, session_id, direction, body, status, ts) VALUES (?,?,?,?,?,?)")
                .params(id, s.id(), "in", text, "SENT", Timestamp.from(clock.instant())).update();
        if (s.advisorId() != null) {
            events.append("message_in", EventStore.advisor(s.advisorId()), s.id(), Map.of(
                    "sessionId", s.id(), "messageId", id, "text", text,
                    "clientTs", (clientTs == null ? clock.instant() : clientTs).toString()));
        }
    }

    public void clientTyping(String accountId, String externalId, boolean typing) {
        sessions.findOpen(accountId, externalId).filter(s -> s.advisorId() != null).ifPresent(s ->
                events.append("client_typing", EventStore.advisor(s.advisorId()), s.id(),
                        Map.of("sessionId", s.id(), "typing", typing)));
    }

    // -------------------------------------------------------------- outgoing

    public Map<String, Object> send(String advisorId, String sessionId, String text, String clientMsgId) {
        Sess s = sessions.get(sessionId).orElseThrow(() -> new CommandException("NOT_FOUND", "Unknown session."));
        if (!advisorId.equals(s.advisorId())) throw new CommandException("NOT_OWNER", "This is not your session.");
        if (clientMsgId == null || clientMsgId.isBlank()) throw new CommandException("BAD_REQUEST", "clientMsgId is required.");

        var dup = jdbc.sql("SELECT id, status FROM message WHERE session_id = ? AND client_msg_id = ?")
                .params(sessionId, clientMsgId).query((rs, i) -> new String[] {rs.getString(1), rs.getString(2)}).optional();
        if (dup.isPresent()) throw new CommandException("DUPLICATE", "Already received.", dup.get()[0]);

        GateResult r = gates.run(new GateContext(sessionId, advisorId, s.state(), text == null ? "" : text));
        if (!r.passed()) {
            events.append("gate_result", EventStore.advisor(advisorId), sessionId, Map.of(
                    "sessionId", sessionId, "commandId", clientMsgId, "passed", false, "gate", r.gate(), "reason", r.reason()));
            throw new CommandException("GATE_BLOCKED", r.reason(), r.gate());
        }

        String id = "m-" + UUID.randomUUID().toString().substring(0, 8);
        try {
            jdbc.sql("INSERT INTO message (id, session_id, direction, body, status, client_msg_id, ts) VALUES (?,?,?,?,?,?,?)")
                    .params(id, sessionId, "out", text, "QUEUED", clientMsgId, Timestamp.from(clock.instant())).update();
        } catch (DuplicateKeyException e) {
            throw new CommandException("DUPLICATE", "Already received.");
        }
        String status = deliver(s, id, text);
        return Map.of("messageId", id, "status", status);
    }

    /** Try to hand the message to the channel; hold it when the channel is not live. */
    private String deliver(Sess s, String messageId, String text) {
        synchronized (adapters.lock(s.accountId())) {
            if (adapters.health(s.accountId()) == AdapterHealth.LIVE) {
                try {
                    adapters.adapter(s.accountId()).sendMessage(s.externalId(), messageId, text);
                    markSent(s, messageId, text);
                    return "SENT";
                } catch (IllegalArgumentException refused) {
                    markFailed(s, messageId, text, refused.getMessage());
                    return "FAILED";
                } catch (RuntimeException e) {
                    log.warn("channel refused message {}: {}", messageId, e.toString());
                    adapters.set(s.accountId(), AdapterHealth.RECOVERING);
                }
            }
            events.append("message_out", EventStore.advisor(s.advisorId()), s.id(),
                    Map.of("sessionId", s.id(), "messageId", messageId, "text", text, "status", "QUEUED"));
            return "QUEUED";
        }
    }

    private void markFailed(Sess s, String messageId, String text, String why) {
        jdbc.sql("UPDATE message SET status = 'FAILED' WHERE id = ?").param(messageId).update();
        events.append("message_out", EventStore.advisor(s.advisorId()), s.id(),
                Map.of("sessionId", s.id(), "messageId", messageId, "text", text, "status", "FAILED", "reason", why == null ? "" : why));
    }

    private void markSent(Sess s, String messageId, String text) {
        jdbc.sql("UPDATE message SET status = 'SENT' WHERE id = ?").param(messageId).update();
        events.append("message_out", EventStore.advisor(s.advisorId()), s.id(),
                Map.of("sessionId", s.id(), "messageId", messageId, "text", text, "status", "SENT"));
    }

    /** Called when a channel comes back: send what was held, in the order it was written. */
    public int flushQueued(String accountId) {
        int sent = 0;
        synchronized (adapters.lock(accountId)) {
            var rows = jdbc.sql("SELECT m.id, m.session_id, m.body FROM message m JOIN session s ON s.id = m.session_id "
                            + "WHERE s.account_id = ? AND m.direction = 'out' AND m.status = 'QUEUED' ORDER BY m.ts, m.id")
                    .param(accountId).query((rs, i) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)}).list();
            for (String[] row : rows) {
                if (adapters.health(accountId) != AdapterHealth.LIVE) break;
                Sess s = sessions.get(row[1]).orElse(null);
                if (s == null) continue;
                try {
                    adapters.adapter(accountId).sendMessage(s.externalId(), row[0], row[2]);
                    markSent(s, row[0], row[2]);
                    sent++;
                } catch (IllegalArgumentException refused) {
                    markFailed(s, row[0], row[2], refused.getMessage());
                } catch (RuntimeException e) {
                    adapters.set(accountId, AdapterHealth.RECOVERING);
                    break;
                }
            }
        }
        return sent;
    }

    public void typing(String advisorId, String sessionId, boolean typing) {
        Sess s = sessions.get(sessionId).orElseThrow(() -> new CommandException("NOT_FOUND", "Unknown session."));
        if (!advisorId.equals(s.advisorId())) throw new CommandException("NOT_OWNER", "This is not your session.");
        if (adapters.health(s.accountId()) != AdapterHealth.LIVE || !"ACTIVE".equals(s.state())) return; // best effort only
        try {
            adapters.adapter(s.accountId()).setTyping(s.externalId(), typing);
        } catch (RuntimeException ignored) {
            // typing indicators are never worth failing a command for
        }
    }

    public List<Map<String, Object>> transcript(String sessionId) {
        return jdbc.sql("SELECT id, direction, body, status, ts FROM message WHERE session_id = ? ORDER BY ts, id")
                .param(sessionId).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("messageId", rs.getString("id"));
                    m.put("direction", rs.getString("direction"));
                    m.put("text", rs.getString("body"));
                    m.put("status", rs.getString("status"));
                    m.put("ts", rs.getTimestamp("ts").toInstant().toString());
                    return m;
                }).list();
    }
}
