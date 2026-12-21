package com.advisor.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.advisor.platform.adapter.AdapterHealth;
import com.advisor.platform.adapter.AdapterSink.SiteChat;
import com.advisor.platform.adapter.AdapterSink.SiteRequest;
import com.advisor.platform.adapter.AdapterSink.ThreadMsg;
import com.advisor.platform.core.Reconciler;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

/** Every action must leave proof that it happened, and our history must match what the marketplace shows. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@Import(TestConfig.class)
class IntegrityTest {
    @LocalServerPort int port;
    @Autowired TestAdapter channel;
    @Autowired Reconciler reconciler;
    @Autowired JdbcClient jdbc;

    @BeforeEach
    void clean() {
        channel.failSends = false;
        channel.autoStart = true;
        channel.autoClose = true;
        if (channel.health() != AdapterHealth.LIVE) channel.setChannel(AdapterHealth.LIVE);
    }

    private String ext() { return "c-" + UUID.randomUUID().toString().substring(0, 6); }

    private WsClient online(String token) throws Exception {
        WsClient c = WsClient.connect(port, token, -1);
        assertThat(c.cmd("{\"cmd\":\"set_presence\",\"state\":\"ONLINE\"}").path("ok").asBoolean()).isTrue();
        return c;
    }

    private String offerTo(WsClient advisor, String ext) {
        int seen = advisor.all("request_offered").size();
        channel.sink.offer(ext, "Sami " + ext, "asks about work");
        return advisor.waitForNew("request_offered", seen, 2000).path("sessionId").asText();
    }

    private String claim(WsClient a, String sid) throws Exception {
        assertThat(a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}").path("ok").asBoolean()).isTrue();
        return sid;
    }

    private String status(String kind, String key) {
        return jdbc.sql("SELECT status FROM expectation WHERE kind = ? AND key_ = ? ORDER BY id DESC LIMIT 1").params(kind, key)
                .query(String.class).optional().orElse("NONE");
    }

    private void waitStatus(String kind, String key, String want, long ms) {
        Wait.until(kind + " " + key + " -> " + want + " (is " + status(kind, key) + ")", ms, () -> status(kind, key).equals(want));
    }

    private int count(String sql, Object... p) { return jdbc.sql(sql).params(p).query(Integer.class).single(); }

    // ----------------------------------------------------------- assertions

    @Test
    void everyActionLeavesProof() throws Exception {
        WsClient a = online("tok-amira");
        String ext = ext();
        String sid = offerTo(a, ext);
        claim(a, sid);
        waitStatus("OFFER_SEEN", sid, "CONFIRMED", 2000);   // the advisor's screen showed the request
        waitStatus("ACCEPT_APPLIED", sid, "CONFIRMED", 2000); // the marketplace opened the chat
        channel.sink.clientMessage(ext, "hello there", null, 1);
        String mid = a.waitFor("message_in", 2000).path("messageId").asText();
        waitStatus("MSG_SEEN", mid, "CONFIRMED", 2000);      // the advisor's screen showed the message
        JsonNode sent = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"text\":\"hi\",\"clientMsgId\":\"x1\"}");
        assertThat(sent.path("ok").asBoolean()).isTrue();
        waitStatus("SEND_CONFIRMED", sent.path("data").path("messageId").asText(), "CONFIRMED", 2000);
        a.cmd("{\"cmd\":\"hang_up\",\"sessionId\":\"" + sid + "\"}");
        waitStatus("HANGUP_APPLIED", sid, "CONFIRMED", 2000); // the marketplace shows the chat as closed
        a.close();
    }

    @Test
    void anOfferNobodyDisplayedIsReportedToTheAdmin() throws Exception {
        WsClient admin = WsClient.connect(port, "dev-admin-token", -1);
        WsClient a = online("tok-karim");
        a.autoAck = false; // a screen that never confirms
        String sid = offerTo(a, ext());
        waitStatus("OFFER_SEEN", sid, "FAILED", 4000);
        assertThat(admin.all("assertion_failed").stream().anyMatch(f -> "OFFER_SEEN".equals(f.path("kind").asText()))).isTrue();
        a.close();
    }

    @Test
    void anAcceptTheMarketplaceNeverShowsIsRetriedThenTheAdvisorIsToldTheTruth() throws Exception {
        channel.autoStart = false;
        WsClient a = online("tok-sana");
        String ext = ext();
        String sid = offerTo(a, ext);
        claim(a, sid);
        waitStatus("ACCEPT_APPLIED", sid, "FAILED", 4000);
        assertThat(channel.accepted.stream().filter(ext::equals).count()).as("tried again before giving up").isGreaterThanOrEqualTo(2);
        JsonNode over = a.waitFor("session_over", 2000);
        assertThat(over.path("reason").asText()).isEqualTo("ACCEPT_FAILED");
        a.close();
    }

    @Test
    void aHangUpTheMarketplaceNeverShowsIsReported() throws Exception {
        channel.autoClose = false;
        WsClient a = online("tok-amira");
        String sid = offerTo(a, ext());
        claim(a, sid);
        a.cmd("{\"cmd\":\"hang_up\",\"sessionId\":\"" + sid + "\"}");
        waitStatus("HANGUP_APPLIED", sid, "FAILED", 4000);
        a.close();
    }

    // -------------------------------------------------------------- history

    @Test
    void theSameMarketplaceMessageIsNeverStoredTwice() throws Exception {
        WsClient a = online("tok-karim");
        String ext = ext();
        String sid = claim(a, offerTo(a, ext));
        channel.sink.clientMessage(ext, "first", null, 1);
        channel.sink.clientMessage(ext, "first", null, 1); // a restarted driver reads the page again
        channel.sink.clientMessage(ext, "second", null, 2);
        Wait.until("two stored", 2000, () -> count("SELECT COUNT(*) FROM message WHERE session_id = ? AND direction = 'in'", sid) == 2);
        Thread.sleep(300);
        assertThat(count("SELECT COUNT(*) FROM message WHERE session_id = ? AND direction = 'in'", sid)).isEqualTo(2);
        a.close();
    }

    @Test
    void aClientMessageWeNeverReceivedIsRecoveredFromThePage() throws Exception {
        WsClient a = online("tok-sana");
        String ext = ext();
        String sid = claim(a, offerTo(a, ext));
        channel.sink.clientMessage(ext, "one", null, 1);
        a.waitFor("message_in", 2000);
        List<ThreadMsg> page = List.of(new ThreadMsg("client", "one"), new ThreadMsg("client", "two"), new ThreadMsg("client", "three"));
        reconciler.onThread("acc-1", ext, "active", page);   // first look: it may only be in flight
        assertThat(count("SELECT COUNT(*) FROM message WHERE session_id = ? AND direction = 'in'", sid)).isEqualTo(1);
        Thread.sleep(450);
        reconciler.onThread("acc-1", ext, "active", page);   // still missing after the settle time: repair
        assertThat(count("SELECT COUNT(*) FROM message WHERE session_id = ? AND direction = 'in'", sid)).isEqualTo(3);
        assertThat(count("SELECT COUNT(*) FROM message WHERE session_id = ? AND source = 'RECOVERED'", sid)).isEqualTo(2);
        Wait.until("advisor sees the recovered messages", 2000, () -> a.all("message_in").stream().filter(f -> f.path("recovered").asBoolean()).count() == 2);
        assertThat(count("SELECT COUNT(*) FROM integrity_issue WHERE session_id = ? AND kind = 'MISSING_CLIENT_MSG' AND repaired = TRUE", sid)).isEqualTo(2);
        reconciler.onThread("acc-1", ext, "active", page);   // checking again changes nothing
        assertThat(count("SELECT COUNT(*) FROM message WHERE session_id = ? AND direction = 'in'", sid)).isEqualTo(3);
        a.close();
    }

    @Test
    void aMessageWeThoughtWasSentButThePageDoesNotShowIsFlaggedAndCorrectedIfItShowsUp() throws Exception {
        WsClient a = online("tok-amira");
        String ext = ext();
        String sid = claim(a, offerTo(a, ext));
        JsonNode r = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"text\":\"are you there\",\"clientMsgId\":\"y1\"}");
        String mid = r.path("data").path("messageId").asText();
        Thread.sleep(450);
        List<ThreadMsg> empty = List.of();
        reconciler.onThread("acc-1", ext, "active", empty);
        Thread.sleep(450);
        reconciler.onThread("acc-1", ext, "active", empty);
        assertThat(jdbc.sql("SELECT status FROM message WHERE id = ?").param(mid).query(String.class).single()).isEqualTo("LOST");
        Wait.until("advisor told", 2000, () -> a.all("message_out").stream().anyMatch(f -> "LOST".equals(f.path("status").asText())));
        reconciler.onThread("acc-1", ext, "active", List.of(new ThreadMsg("advisor", "are you there"))); // it was only late
        assertThat(jdbc.sql("SELECT status FROM message WHERE id = ?").param(mid).query(String.class).single()).isEqualTo("SENT");
        a.close();
    }

    @Test
    void anAdvisorMessageTypedDirectlyInTheAccountIsReported() throws Exception {
        WsClient a = online("tok-karim");
        String ext = ext();
        String sid = claim(a, offerTo(a, ext));
        List<ThreadMsg> page = List.of(new ThreadMsg("advisor", "typed by hand on the site"));
        reconciler.onThread("acc-1", ext, "active", page);
        Thread.sleep(450);
        reconciler.onThread("acc-1", ext, "active", page);
        assertThat(count("SELECT COUNT(*) FROM integrity_issue WHERE session_id = ? AND kind = 'EXTERNAL_MESSAGE'", sid)).isEqualTo(1);
        a.close();
    }

    // ------------------------------------------------------------- requests

    @Test
    void aRequestThePageShowsButWeNeverHeardOfIsOffered() throws Exception {
        WsClient a = online("tok-sana");
        String ext = ext();
        var req = List.of(new SiteRequest(ext, "Layla", "asks about love"));
        reconciler.onSnapshot("acc-1", req, List.<SiteChat>of());
        Thread.sleep(450);
        reconciler.onSnapshot("acc-1", req, List.<SiteChat>of());
        JsonNode offer = a.waitFor("request_offered", 2000);
        assertThat(offer.path("clientName").asText()).isEqualTo("Layla");
        assertThat(count("SELECT COUNT(*) FROM integrity_issue WHERE kind = 'MISSED_OFFER' AND ref = ?", ext)).isEqualTo(1);
        a.close();
    }

    @Test
    void aRequestWeOfferThatThePageNoLongerHasIsWithdrawn() throws Exception {
        WsClient a = online("tok-amira");
        String ext = ext();
        String sid = offerTo(a, ext);
        Thread.sleep(450);
        reconciler.onSnapshot("acc-1", List.of(), List.of());
        Thread.sleep(450);
        reconciler.onSnapshot("acc-1", List.of(), List.of());
        assertThat(jdbc.sql("SELECT state FROM session WHERE id = ?").param(sid).query(String.class).single()).isEqualTo("EXPIRED");
        a.close();
    }

    @Test
    void aChatThePageShowsAsFinishedButWeWereNeverToldIsClosed() throws Exception {
        WsClient a = online("tok-karim");
        String ext = ext();
        String sid = claim(a, offerTo(a, ext));
        var chats = List.of(new SiteChat(ext, "ended"));
        reconciler.onSnapshot("acc-1", List.of(), chats);
        Thread.sleep(450);
        reconciler.onSnapshot("acc-1", List.of(), chats);
        assertThat(a.waitFor("session_over", 2000).path("reason").asText()).isEqualTo("CLIENT_HANGUP");
        assertThat(count("SELECT COUNT(*) FROM integrity_issue WHERE session_id = ? AND kind = 'SITE_ENDED_UNNOTIFIED'", sid)).isEqualTo(1);
        a.close();
    }
}
