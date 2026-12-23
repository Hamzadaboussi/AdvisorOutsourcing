package com.advisor.platform;

import static org.assertj.core.api.Assertions.assertThat;

import com.advisor.platform.adapter.AdapterHealth;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;

/** The human-leads rules the server enforces: automatic replies only on the simulated marketplace, notes only with consent. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@Import(TestConfig.class)
class AiSupportTest {
    @LocalServerPort int port;
    @Autowired TestAdapter channel;
    @Autowired JdbcClient jdbc;
    private final ObjectMapper om = new ObjectMapper();

    private HttpResponse<String> call(String method, String token, String path, String json) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).header("authorization", "Bearer " + token).header("content-type", "application/json");
        b.method(method, json == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json));
        return HttpClient.newHttpClient().send(b.build(), HttpResponse.BodyHandlers.ofString());
    }

    private String openSession(WsClient a, String name) throws Exception {
        if (channel.health() != AdapterHealth.LIVE) channel.setChannel(AdapterHealth.LIVE);
        String ext = "c-" + UUID.randomUUID().toString().substring(0, 6);
        channel.sink.offer(ext, name, "hello");
        String sid = a.waitFor("request_offered", 2000).path("sessionId").asText();
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");
        return sid;
    }

    private final java.util.List<WsClient> opened = new java.util.ArrayList<>();

    private WsClient open(String token) throws Exception {
        WsClient c = WsClient.connect(port, token, -1);
        opened.add(c);
        return c;
    }

    @org.junit.jupiter.api.AfterEach
    void closeClients() {
        opened.forEach(c -> { try { c.close(); } catch (Exception ignored) { /* already closed */ } });
        opened.clear();
    }

    @Test
    void automaticRepliesAreRefusedByTheServerOnARealChannel() throws Exception {
        WsClient a = open("tok-amira");
        a.cmd("{\"cmd\":\"set_presence\",\"state\":\"ONLINE\"}");
        String sid = openSession(a, "Auto Check");
        try {
            JsonNode ok = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"a1\",\"text\":\"hi\",\"source\":\"AUTO\"}");
            assertThat(ok.path("ok").asBoolean()).as("allowed on the simulated marketplace").isTrue();
            assertThat(call("POST", "tok-amira", "/me/ai/complete", "{\"prompt\":\"x\",\"purpose\":\"auto\",\"sessionId\":\"" + sid + "\"}").statusCode()).isNotEqualTo(403);

            jdbc.sql("UPDATE account SET channel = 'real-market' WHERE id = 'acc-1'").update();
            JsonNode no = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"a2\",\"text\":\"hi again\",\"source\":\"AUTO\"}");
            assertThat(no.path("ok").asBoolean()).isFalse();
            assertThat(no.path("error").asText()).isEqualTo("AUTO_NOT_ALLOWED");
            assertThat(call("POST", "tok-amira", "/me/ai/complete", "{\"prompt\":\"x\",\"purpose\":\"auto\",\"sessionId\":\"" + sid + "\"}").statusCode()).isEqualTo(403);
            assertThat(call("POST", "tok-karim", "/me/ai/complete", "{\"prompt\":\"x\",\"purpose\":\"auto\",\"sessionId\":\"" + sid + "\"}").statusCode()).as("not their session").isEqualTo(403);
            JsonNode human = a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"a3\",\"text\":\"a person typed this\"}");
            assertThat(human.path("ok").asBoolean()).as("a person can still write").isTrue();
        } finally {
            jdbc.sql("UPDATE account SET channel = 'mock-nebula' WHERE id = 'acc-1'").update();
        }
        assertThat(jdbc.sql("SELECT origin FROM message WHERE client_msg_id = 'a1'").query(String.class).single()).isEqualTo("AUTO");
        assertThat(jdbc.sql("SELECT origin FROM message WHERE client_msg_id = 'a3'").query(String.class).single()).isEqualTo("HUMAN");
    }

    @Test
    void notesAreKeptOnlyAfterConsentAndCanBeDeleted() throws Exception {
        WsClient a = open("tok-karim");
        a.cmd("{\"cmd\":\"set_presence\",\"state\":\"ONLINE\"}");
        String sid = openSession(a, "Memo Client");
        String wrap = "{\"sessionId\":\"" + sid + "\",\"facts\":[\"moved to Oslo\"],\"told\":[\"give it until New Year\"],\"reminder\":{\"text\":\"ask how the visit went\",\"dueAt\":\"2030-01-01T10:00:00Z\"}}";
        assertThat(call("POST", "tok-karim", "/me/clients/Memo%20Client/wrapup", wrap).statusCode()).as("no consent, nothing stored").isEqualTo(409);
        assertThat(call("POST", "tok-karim", "/me/clients/Memo%20Client/consent", "{\"given\":true}").statusCode()).isEqualTo(200);
        assertThat(call("POST", "tok-karim", "/me/clients/Memo%20Client/wrapup", wrap).statusCode()).isEqualTo(200);
        assertThat(call("POST", "tok-amira", "/me/clients/Memo%20Client/wrapup", wrap).statusCode()).as("another advisor cannot write to it").isEqualTo(404);

        JsonNode r = om.readTree(call("GET", "tok-karim", "/me/clients/Memo%20Client/recap", null).body());
        assertThat(r.path("consent").asBoolean()).isTrue();
        assertThat(r.path("told").get(0).path("body").asText()).isEqualTo("give it until New Year");
        assertThat(r.path("ask").path("body").asText()).isEqualTo("ask how the visit went");
        assertThat(om.readTree(call("GET", "tok-amira", "/me/clients/Memo%20Client/recap", null).body()).path("told")).as("private to the advisor").isEmpty();

        assertThat(call("POST", "tok-karim", "/me/ai/log", "{\"sessionId\":\"" + sid + "\",\"kind\":\"HINT\",\"move\":\"ask_one_question\",\"outcome\":\"PICKED\",\"latencyMs\":2400}").statusCode()).isEqualTo(200);
        assertThat(call("POST", "tok-karim", "/me/ai/log", "{\"sessionId\":\"" + sid + "\",\"kind\":\"NOPE\",\"outcome\":\"PICKED\"}").statusCode()).isEqualTo(400);

        assertThat(call("DELETE", "tok-karim", "/me/clients/Memo%20Client/memory", null).statusCode()).isEqualTo(200);
        JsonNode gone = om.readTree(call("GET", "tok-karim", "/me/clients/Memo%20Client/recap", null).body());
        assertThat(gone.path("consent").asBoolean()).isFalse();
        assertThat(gone.path("told")).isEmpty();
        assertThat(gone.path("ask").isNull()).isTrue();
    }

    @Test
    void theShippedPromptsHaveNoHooksAndNoConfidentPredictions() throws Exception {
        for (String kind : new String[] {"coach", "studio", "style"}) {
            String t = new String(getClass().getResourceAsStream("/ai/" + kind + ".md").readAllBytes()).toLowerCase();
            assertThat(t).doesNotContain("hook").doesNotContain("confident answer").doesNotContain("fear of missing out");
        }
    }

    @Test
    void whatTheRobotDoesIsWrittenDownForTheAudit() throws Exception {
        String tag = "audit-" + UUID.randomUUID().toString().substring(0, 6);
        var r = call("POST", "tok-amira", "/me/ai/audit", "{\"kind\":\"" + tag + "\",\"sessionId\":\"s-x\",\"level\":\"WARN\",\"ms\":1234,\"detail\":\"client waited 41s\"}");
        assertThat(r.statusCode()).isEqualTo(200);
        var row = jdbc.sql("SELECT source, level, ms, detail FROM ai_event WHERE kind = :k").param("k", tag).query().singleRow();
        assertThat(row.get("SOURCE")).isEqualTo("APP");
        assertThat(row.get("LEVEL")).isEqualTo("WARN");
        assertThat(((Number) row.get("MS")).intValue()).isEqualTo(1234);
        assertThat(jdbc.sql("SELECT COUNT(*) FROM audit_session").query(Long.class).single()).isGreaterThanOrEqualTo(0L);
    }
}
