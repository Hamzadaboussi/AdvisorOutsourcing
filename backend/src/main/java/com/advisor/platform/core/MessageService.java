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
import org.springframework.beans.factory.annotation.Value;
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
    private final Expectations expectations;
    private final PresenceService presence;
    private final long msgAckMs;

    public MessageService(JdbcClient jdbc, SessionRepo sessions, EventStore events, GateChain gates,
                          AdapterRegistry adapters, Clock clock, Expectations expectations, PresenceService presence,
                          @Value("${advisor.assert.msg-ack-ms:4000}") long msgAckMs) {
        this.expectations = expectations;
        this.presence = presence;
        this.msgAckMs = msgAckMs;
        this.jdbc = jdbc;
        this.sessions = sessions;
        this.events = events;
        this.gates = gates;
        this.adapters = adapters;
        this.clock = clock;
    }

    // -------------------------------------------------------------- incoming

    public void clientMessage(String accountId, String externalId, String text, Instant clientTs) {
        clientMessage(accountId, externalId, text, clientTs, 0);
    }

    /** `ordinal` is the message's place in the marketplace's thread; with it, a repeat is recognised and ignored. */
    public void clientMessage(String accountId, String externalId, String text, Instant clientTs, int ordinal) {
        Sess s = sessions.findOpen(accountId, externalId).orElse(null);
        if (s == null) {
            log.warn("message for unknown session {}/{} dropped", accountId, externalId);
            return;
        }
        storeIncoming(s, text, clientTs, ordinal, "LIVE");
    }

    /** The reconciler found a client message the marketplace shows and we never received. */
    public void recoverIncoming(Sess s, String text, int ordinal) {
        storeIncoming(s, text, null, ordinal, "RECOVERED");
    }

    private void storeIncoming(Sess s, String text, Instant clientTs, int ordinal, String source) {
        String id = "m-" + UUID.randomUUID().toString().substring(0, 8);
        try {
            jdbc.sql("INSERT INTO message (id, session_id, direction, body, status, ts, ext_seq, source) VALUES (?,?,?,?,?,?,?,?)")
                    .params(id, s.id(), "in", text, "SENT", Timestamp.from(clock.instant()), ordinal > 0 ? ordinal : null, source).update();
        } catch (DuplicateKeyException already) {
            return; // the same message of the marketplace's thread was stored before
        }
        if (s.advisorId() != null) {
            // the proof must be waiting before the event goes out: the screen can answer within a millisecond
            if ("ENDED".equals(s.state())) expectations.deferred("MSG_SEEN", id, s.id(), "the chat was already finished; it is kept in the history");
            else if ("OFFLINE".equals(presence.effective(s.advisorId()))) expectations.deferred("MSG_SEEN", id, s.id(), "the advisor is offline; they see it when they return");
            else expectations.expect("MSG_SEEN", id, s.id(), s.advisorId(), msgAckMs, null);
            Map<String, Object> ev = new LinkedHashMap<>();
            ev.put("sessionId", s.id());
            ev.put("messageId", id);
            ev.put("text", text);
            ev.put("clientTs", (clientTs == null ? clock.instant() : clientTs).toString());
            if ("RECOVERED".equals(source)) ev.put("recovered", true);
            events.append("message_in", EventStore.advisor(s.advisorId()), s.id(), ev);
        }
    }

    /** What is in our history for a session, in the marketplace's own terms. */
    public List<Map<String, Object>> rows(String sessionId) {
        return jdbc.sql("SELECT id, direction, body, status, ts, ext_seq FROM message WHERE session_id = ? ORDER BY ts, id")
                .param(sessionId).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getString("id"));
                    m.put("dir", rs.getString("direction"));
                    m.put("text", rs.getString("body"));
                    m.put("status", rs.getString("status"));
                    m.put("ts", rs.getTimestamp("ts").toInstant());
                    m.put("seq", rs.getObject("ext_seq"));
                    return m;
                }).list();
    }

    public void setStatus(Sess s, String messageId, String status, String reason) {
        jdbc.sql("UPDATE message SET status = ? WHERE id = ?").params(status, messageId).update();
        String text = jdbc.sql("SELECT body FROM message WHERE id = ?").param(messageId).query(String.class).optional().orElse("");
        events.append("message_out", EventStore.advisor(s.advisorId()), s.id(), Map.of(
                "sessionId", s.id(), "messageId", messageId, "text", text, "status", status, "reason", reason == null ? "" : reason));
    }

    public void clientTyping(String accountId, String externalId, boolean typing) {
        sessions.findOpen(accountId, externalId).filter(s -> s.advisorId() != null).ifPresent(s ->
                events.append("client_typing", EventStore.advisor(s.advisorId()), s.id(),
                        Map.of("sessionId", s.id(), "typing", typing)));
    }

    // -------------------------------------------------------------- outgoing

    public Map<String, Object> send(String advisorId, String sessionId, String text, String clientMsgId) {
        return send(advisorId, sessionId, text, clientMsgId, "HUMAN");
    }

    /** Where automatic replies are allowed: only on the simulated marketplace. Real clients only ever get what a person sent. */
    public static final String AUTO_CHANNEL = "mock-nebula";

    /** source is HUMAN (a person pressed Send) or AUTO (the automatic reply). AUTO is refused unless the account is the mock one. */
    public Map<String, Object> send(String advisorId, String sessionId, String text, String clientMsgId, String source) {
        Sess s = sessions.get(sessionId).orElseThrow(() -> new CommandException("NOT_FOUND", "Unknown session."));
        if (!advisorId.equals(s.advisorId())) throw new CommandException("NOT_OWNER", "This is not your session.");
        boolean auto = "AUTO".equals(source);
        if (auto && !AUTO_CHANNEL.equals(sessions.channelOf(s.accountId()))) {
            throw new CommandException("AUTO_NOT_ALLOWED", "Automatic replies are only allowed on the simulated marketplace.");
        }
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
            jdbc.sql("INSERT INTO message (id, session_id, direction, body, status, client_msg_id, ts, origin) VALUES (?,?,?,?,?,?,?,?)")
                    .params(id, sessionId, "out", text, "QUEUED", clientMsgId, Timestamp.from(clock.instant()), auto ? "AUTO" : "HUMAN").update();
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
        expectations.confirmed("SEND_CONFIRMED", messageId, s.id(), "the channel confirmed it");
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
                if (!"ACTIVE".equals(s.state())) {
                    // the chat is over: this can never be delivered, and must not block the ones behind it
                    markFailed(s, row[0], row[2], "the chat ended before this was sent");
                    continue;
                }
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
