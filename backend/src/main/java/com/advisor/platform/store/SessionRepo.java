package com.advisor.platform.store;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class SessionRepo {
    private final JdbcClient jdbc;

    public SessionRepo(JdbcClient jdbc) { this.jdbc = jdbc; }

    private final java.util.concurrent.ConcurrentHashMap<String, String> markets = new java.util.concurrent.ConcurrentHashMap<>();

    /** The marketplace a session came from, as the advisor knows it (Nebula, AstroTalk). */
    /** The channel an account runs on, for example "mock-nebula". */
    public String channelOf(String accountId) {
        return jdbc.sql("SELECT channel FROM account WHERE id = ?").param(accountId).query(String.class).optional().orElse("");
    }

    public String market(String accountId) {
        return markets.computeIfAbsent(accountId, (id) -> jdbc.sql("SELECT label FROM account WHERE id = ?").param(id).query(String.class).optional().orElse("Marketplace"));
    }

    private static Instant ts(ResultSet rs, String c) throws SQLException {
        Timestamp t = rs.getTimestamp(c);
        return t == null ? null : t.toInstant();
    }

    private static Sess map(ResultSet rs, int i) throws SQLException {
        return new Sess(rs.getString("id"), rs.getString("account_id"), rs.getString("external_id"),
                rs.getString("client_name"), rs.getString("client_hint"), rs.getString("state"),
                rs.getString("advisor_id"), ts(rs, "offered_at"), ts(rs, "offer_expires_at"),
                ts(rs, "started_at"), ts(rs, "end_at"), rs.getLong("pack_ms"),
                rs.getString("over_reason"), ts(rs, "ended_at"));
    }

    public void insertOffered(Sess s) {
        String clientId = clientId(s.accountId(), s.clientName());
        jdbc.sql("INSERT INTO session (id, account_id, client_id, external_id, client_hint, state, offered_at, offer_expires_at, pack_ms) "
                        + "VALUES (?,?,?,?,?,?,?,?,?)")
                .params(s.id(), s.accountId(), clientId, s.externalId(), s.clientHint(), "OFFERED",
                        Timestamp.from(s.offeredAt()), Timestamp.from(s.offerExpiresAt()), s.packMs())
                .update();
    }

    /** The client of an account by name, created on first sight. */
    public String clientId(String accountId, String name) {
        String key = name.trim().toLowerCase();
        var found = jdbc.sql("SELECT id FROM client WHERE account_id = ? AND name_key = ?").params(accountId, key).query(String.class).optional();
        if (found.isPresent()) return found.get();
        String id = "cl-" + java.util.UUID.randomUUID().toString().substring(0, 12);
        try {
            jdbc.sql("INSERT INTO client (id, account_id, name, name_key, created_at) VALUES (?,?,?,?,?)")
                    .params(id, accountId, name.trim(), key, Timestamp.from(java.time.Instant.now())).update();
            return id;
        } catch (org.springframework.dao.DuplicateKeyException e) {
            return jdbc.sql("SELECT id FROM client WHERE account_id = ? AND name_key = ?").params(accountId, key).query(String.class).single();
        }
    }

    public Optional<Sess> get(String id) {
        return jdbc.sql("SELECT * FROM session_full WHERE id = ?").param(id).query(SessionRepo::map).optional();
    }

    /** The newest session of an external id that is not finished. */
    public Optional<Sess> findOpen(String accountId, String externalId) {
        return jdbc.sql("SELECT * FROM session_full WHERE account_id = ? AND external_id = ? AND state IN ('OFFERED','ACTIVE','OVER') "
                        + "ORDER BY offered_at DESC LIMIT 1")
                .params(accountId, externalId).query(SessionRepo::map).optional();
    }

    /** A session that is still running (requested or in chat) with the same client on the same marketplace account. */
    public Optional<Sess> findOpenClient(String accountId, String clientName) {
        return jdbc.sql("SELECT * FROM session_full WHERE account_id = ? AND lower(trim(client_name)) = lower(trim(?)) "
                        + "AND state IN ('OFFERED','ACTIVE') ORDER BY offered_at DESC LIMIT 1")
                .params(accountId, clientName).query(SessionRepo::map).optional();
    }

    /** The newest session of an external id, finished or not. */
    public Optional<Sess> findLatest(String accountId, String externalId) {
        return jdbc.sql("SELECT * FROM session_full WHERE account_id = ? AND external_id = ? ORDER BY offered_at DESC LIMIT 1")
                .params(accountId, externalId).query(SessionRepo::map).optional();
    }

    /** Finished sessions that are still worth one more comparison with the marketplace. */
    public List<Sess> endedSince(Instant since) {
        return jdbc.sql("SELECT * FROM session_full WHERE state = 'ENDED' AND ended_at >= ? ORDER BY ended_at")
                .param(java.sql.Timestamp.from(since)).query(SessionRepo::map).list();
    }

    public List<Sess> byState(String... states) {
        String in = String.join(",", java.util.Collections.nCopies(states.length, "?"));
        var spec = jdbc.sql("SELECT * FROM session_full WHERE state IN (" + in + ") ORDER BY offered_at");
        for (String s : states) spec = spec.param(s);
        return spec.query(SessionRepo::map).list();
    }

    public List<Sess> activeOfAccount(String accountId) {
        return jdbc.sql("SELECT * FROM session_full WHERE account_id = ? AND state = 'ACTIVE'").param(accountId)
                .query(SessionRepo::map).list();
    }

    public List<Sess> recent(int limit) {
        return jdbc.sql("SELECT * FROM session_full ORDER BY offered_at DESC LIMIT " + Math.max(1, Math.min(limit, 500)))
                .query(SessionRepo::map).list();
    }

    public int activeCount(String advisorId) {
        return jdbc.sql("SELECT COUNT(*) FROM session WHERE advisor_id = ? AND state = 'ACTIVE'").param(advisorId)
                .query(Integer.class).single();
    }

    /** Atomic claim: only one caller can move a still-open offer to ACTIVE. */
    public boolean claim(String sessionId, String advisorId, Instant now, Instant endAt) {
        return jdbc.sql("UPDATE session SET state = 'ACTIVE', advisor_id = ?, started_at = ?, end_at = ? "
                        + "WHERE id = ? AND state = 'OFFERED' AND offer_expires_at > ?")
                .params(advisorId, Timestamp.from(now), Timestamp.from(endAt), sessionId, Timestamp.from(now))
                .update() == 1;
    }

    public boolean expireOffer(String sessionId) {
        return jdbc.sql("UPDATE session SET state = 'EXPIRED', ended_at = CURRENT_TIMESTAMP WHERE id = ? AND state = 'OFFERED'")
                .param(sessionId).update() == 1;
    }

    public boolean markOver(String sessionId, String reason) {
        return jdbc.sql("UPDATE session SET state = 'OVER', over_reason = ? WHERE id = ? AND state = 'ACTIVE'")
                .params(reason, sessionId).update() == 1;
    }

    public boolean markEnded(String sessionId, Instant now) {
        return jdbc.sql("UPDATE session SET state = 'ENDED', ended_at = ? WHERE id = ? AND state = 'OVER'")
                .params(Timestamp.from(now), sessionId).update() == 1;
    }

    public void reopen(String sessionId, Instant newEnd) {
        jdbc.sql("UPDATE session SET state = 'ACTIVE', over_reason = NULL, end_at = ? WHERE id = ?")
                .params(Timestamp.from(newEnd), sessionId).update();
    }

    public void setEnd(String sessionId, Instant newEnd) {
        jdbc.sql("UPDATE session SET end_at = ? WHERE id = ?").params(Timestamp.from(newEnd), sessionId).update();
    }

    public void reassign(String sessionId, String advisorId) {
        jdbc.sql("UPDATE session SET advisor_id = ? WHERE id = ?").params(advisorId, sessionId).update();
    }
}
