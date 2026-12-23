package com.advisor.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.advisor.platform.adapter.AdapterHealth;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@Import(TestConfig.class)
class PlatformFlowTest {
    @LocalServerPort int port;
    @Autowired TestAdapter channel;

    @BeforeEach
    void channelLive() {
        if (channel.health() != AdapterHealth.LIVE || channel.failSends) {
            channel.failSends = false;
            channel.setChannel(AdapterHealth.LIVE);
        }
    }

    private String ext() { return "c-" + UUID.randomUUID().toString().substring(0, 6); }

    private WsClient online(String token) throws Exception {
        WsClient c = WsClient.connect(port, token, -1);
        assertThat(c.cmd("{\"cmd\":\"set_presence\",\"state\":\"ONLINE\"}").path("ok").asBoolean()).isTrue();
        return c;
    }

    /** Offers a request and returns the sessionId as seen by the given advisor. */
    private String offerTo(WsClient advisor, String ext) {
        int seen = advisor.all("request_offered").size();
        channel.sink.offer(ext, "Sami " + ext, "asks about work");
        return advisor.waitForNew("request_offered", seen, 2000).path("sessionId").asText();
    }

    @Test
    void theSameClientNeverHasTwoSessionsAtOnce() throws Exception {
        WsClient a = online("tok-amira");
        String ext1 = ext();
        int seen = a.all("request_offered").size();
        channel.sink.offer(ext1, "Twin Client", "first request");
        String sid = a.waitForNew("request_offered", seen, 2000).path("sessionId").asText();
        // the same client asks again while the first request is still open: it is not a second session
        channel.sink.offer(ext(), "twin client ", "second request");
        Thread.sleep(300);
        assertThat(a.all("request_offered").size()).isEqualTo(seen + 1);
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");
        channel.sink.offer(ext(), "Twin Client", "third request while chatting");
        Thread.sleep(300);
        assertThat(a.all("request_offered").size()).isEqualTo(seen + 1);
    }

    @Test
    void onlyOneAdvisorWinsAClaim() throws Exception {
        WsClient a = online("tok-amira");
        WsClient b = online("tok-karim");
        String ext = ext();
        String sid = offerTo(a, ext);
        b.waitFor("request_offered", 2000);

        JsonNode ra = a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");
        JsonNode rb = b.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");

        assertThat(ra.path("ok").asBoolean()).isTrue();
        assertThat(rb.path("ok").asBoolean()).isFalse();
        assertThat(rb.path("error").asText()).isEqualTo("TAKEN");
        assertThat(channel.accepted).contains(ext);
        assertThat(b.waitFor("request_taken", 2000).path("byAdvisorId").asText()).isEqualTo("adv-amira");
        a.close();
        b.close();
    }

    @Test
    void outgoingMessagesPassGatesAndAreIdempotent() throws Exception {
        WsClient a = online("tok-sana");
        String ext = ext();
        String sid = offerTo(a, ext);
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");

        JsonNode ok = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"m1\",\"text\":\"hey i hear you\"}");
        assertThat(ok.path("ok").asBoolean()).isTrue();
        assertThat(ok.path("data").path("status").asText()).isEqualTo("SENT");
        assertThat(channel.sent).contains(ext + ":hey i hear you");

        JsonNode dup = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"m1\",\"text\":\"hey i hear you\"}");
        assertThat(dup.path("error").asText()).isEqualTo("DUPLICATE");
        assertThat(channel.sent.stream().filter(x -> x.equals(ext + ":hey i hear you")).count()).isEqualTo(1);

        JsonNode phone = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"m2\",\"text\":\"call me on +216 22 333 444\"}");
        assertThat(phone.path("error").asText()).isEqualTo("GATE_BLOCKED");
        assertThat(phone.path("extra").asText()).isEqualTo("contact_details");
        assertThat(a.waitFor("gate_result", 2000).path("passed").asBoolean()).isFalse();
        assertThat(channel.sent.stream().anyMatch(x -> x.contains("216"))).isFalse();

        JsonNode toolong = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"m3\",\"text\":\"" + "x".repeat(500) + "\"}");
        assertThat(toolong.path("extra").asText()).isEqualTo("length");
        a.close();
    }

    @Test
    void packTimerClosesTheSessionOnTheServerAndOnlyANoteIsLeft() throws Exception {
        WsClient a = online("tok-amira");
        String sid = offerTo(a, ext());
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");

        JsonNode warn = a.waitFor("session_warning", 3000);
        assertThat(warn.path("secondsLeft").asInt()).isEqualTo(1);
        JsonNode over = a.waitFor("session_over", 4000);
        assertThat(over.path("reason").asText()).isEqualTo("TIME");

        JsonNode late = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"late\",\"text\":\"one more thing\"}");
        assertThat(late.path("error").asText()).isEqualTo("GATE_BLOCKED");
        assertThat(late.path("extra").asText()).isEqualTo("session_open");

        JsonNode note = a.cmd("{\"cmd\":\"save_note\",\"sessionId\":\"" + sid + "\",\"text\":\"worried about work\",\"mood\":\"anxious\"}");
        assertThat(note.path("ok").asBoolean()).isTrue();
        assertThat(a.waitFor("session_ended", 2000).path("sessionId").asText()).isEqualTo(sid);
        a.close();
    }

    @Test
    void clientHangUpClosesTheSession() throws Exception {
        WsClient a = online("tok-karim");
        String ext = ext();
        String sid = offerTo(a, ext);
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");
        channel.sink.clientEnded(ext);
        assertThat(a.waitFor("session_over", 2000).path("reason").asText()).isEqualTo("CLIENT_HANGUP");
        a.close();
    }

    @Test
    void boughtTimeReopensASessionThatIsNotYetEnded() throws Exception {
        WsClient a = online("tok-sana");
        String ext = ext();
        String sid = offerTo(a, ext);
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");
        a.waitFor("session_over", 4000);
        channel.sink.clientBoughtTime(ext, 5000);
        assertThat(a.waitFor("pack_extended", 2000).path("sessionId").asText()).isEqualTo(sid);
        JsonNode ok = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"again\",\"text\":\"ok we continue\"}");
        assertThat(ok.path("ok").asBoolean()).isTrue();
        a.close();
    }

    @Test
    void messagesAreHeldWhileTheChannelIsDownAndSentInOrderOnRecovery() throws Exception {
        WsClient a = online("tok-amira");
        String ext = ext();
        String sid = offerTo(a, ext);
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");

        channel.failSends = true;
        channel.setChannel(AdapterHealth.RECOVERING);
        assertThat(a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"h1\",\"text\":\"first\"}")
                .path("data").path("status").asText()).isEqualTo("QUEUED");
        assertThat(a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"h2\",\"text\":\"second\"}")
                .path("data").path("status").asText()).isEqualTo("QUEUED");
        assertThat(a.all("channel_state").stream().anyMatch(f -> "RECOVERING".equals(f.path("state").asText()))).isTrue();
        assertThat(channel.sent.stream().anyMatch(x -> x.startsWith(ext))).isFalse();

        channel.failSends = false;
        channel.setChannel(AdapterHealth.LIVE);
        Wait.until("both flushed", 3000, () -> channel.sent.stream().filter(x -> x.startsWith(ext)).count() == 2);
        var mine = channel.sent.stream().filter(x -> x.startsWith(ext)).toList();
        assertThat(mine).containsExactly(ext + ":first", ext + ":second");
        a.close();
    }

    @Test
    void aSingleFailedSendDoesNotLeaveTheChannelStuckHeld() throws Exception {
        WsClient a = online("tok-amira");
        String ext = ext();
        String sid = offerTo(a, ext);
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");

        // the site is up but does not confirm one send (a slow moment): the adapter itself never reports a change
        channel.failSends = true;
        assertThat(a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"s1\",\"text\":\"hi\"}")
                .path("data").path("status").asText()).isEqualTo("QUEUED");
        channel.failSends = false;
        assertThat(a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"s2\",\"text\":\"still there\"}")
                .path("data").path("status").asText()).isEqualTo("QUEUED"); // keeps its place behind the first

        Wait.until("both sent in order without any channel report", 6000, () -> channel.sent.stream().filter(x -> x.startsWith(ext)).count() == 2);
        assertThat(channel.sent.stream().filter(x -> x.startsWith(ext)).toList()).containsExactly(ext + ":hi", ext + ":still there");
        a.close();
    }

    @Test
    void heldMessagesOfAnEndedChatDoNotBlockTheLiveOnes() throws Exception {
        WsClient a = online("tok-karim");
        String old = ext(), cur = ext();
        String s1 = offerTo(a, old);
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + s1 + "\"}");
        channel.failSends = true;
        channel.setChannel(AdapterHealth.RECOVERING);
        a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + s1 + "\",\"clientMsgId\":\"o1\",\"text\":\"stale\"}");
        channel.sink.clientEnded(old);
        a.waitFor("session_over", 3000);
        a.cmd("{\"cmd\":\"hang_up\",\"sessionId\":\"" + s1 + "\"}");
        channel.failSends = false;
        channel.setChannel(AdapterHealth.LIVE);
        String s2 = offerTo(a, cur);
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + s2 + "\"}");
        assertThat(a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + s2 + "\",\"clientMsgId\":\"c1\",\"text\":\"fresh\"}")
                .path("data").path("status").asText()).isEqualTo("SENT");
        assertThat(channel.sent.stream().anyMatch(x -> x.equals(old + ":stale"))).isFalse();
        a.cmd("{\"cmd\":\"hang_up\",\"sessionId\":\"" + s2 + "\"}");
        a.close();
    }

    @Test
    void aSessionIsClosedWhenTheChannelStaysDown() throws Exception {
        WsClient a = online("tok-karim");
        String sid = offerTo(a, ext());
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");
        channel.setChannel(AdapterHealth.DOWN);
        assertThat(a.waitFor("session_over", 4000).path("reason").asText()).isIn("CHANNEL_LOST", "TIME");
        a.close();
    }

    @Test
    void reconnectReplaysOnlyWhatWasMissed() throws Exception {
        WsClient a = online("tok-sana");
        String ext = ext();
        String sid = offerTo(a, ext);
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");
        channel.sink.clientMessage(ext, "are you there", null);
        a.waitFor("message_in", 2000);
        long seen = a.lastSeq();
        a.close();

        channel.sink.clientMessage(ext, "hello??", null);
        channel.sink.clientMessage(ext, "please answer", null);

        WsClient b = WsClient.connect(port, "tok-sana", seen);
        Wait.until("replayed 2", 3000, () -> b.all("message_in").size() == 2);
        assertThat(b.all("message_in").get(0).path("text").asText()).isEqualTo("hello??");
        assertThat(b.all("message_in").get(1).path("text").asText()).isEqualTo("please answer");
        assertThat(b.all("message_in").stream().noneMatch(f -> f.path("text").asText().equals("are you there"))).isTrue();
        // strictly increasing seq with no repeats
        var seqs = b.frames.stream().filter(f -> f.has("seq")).map(f -> f.get("seq").asLong()).toList();
        assertThat(seqs).isSorted().doesNotHaveDuplicates();
        b.close();
    }

    @Test
    void goingOfflineWithALiveSessionIsRefusedAndBusyShowsAtCapacity() throws Exception {
        WsClient a = online("tok-amira");
        String s1 = offerTo(a, ext());
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + s1 + "\"}");
        JsonNode off = a.cmd("{\"cmd\":\"set_presence\",\"state\":\"OFFLINE\"}");
        assertThat(off.path("error").asText()).isEqualTo("HAS_LIVE_SESSIONS");

        String s2 = offerTo(a, ext());
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + s2 + "\"}");
        Wait.until("busy", 2000, () -> a.all("presence").stream().anyMatch(f -> "BUSY".equals(f.path("state").asText())));
        a.close();
    }

    @Test
    void anUnknownTokenIsRejected() {
        org.junit.jupiter.api.Assertions.assertThrows(Exception.class, () -> WsClient.connect(port, "nope", 0));
    }
}
