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
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@Import(TestConfig.class)
class StatsTest {
    @LocalServerPort int port;
    @Autowired TestAdapter channel;
    @Autowired com.advisor.platform.store.SessionRepo repo;

    private JsonNode get(String token, String path) throws Exception {
        HttpResponse<String> r = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).header("authorization", "Bearer " + token).build(), HttpResponse.BodyHandlers.ofString());
        assertThat(r.statusCode()).isEqualTo(200);
        return new ObjectMapper().readTree(r.body());
    }

    @Test
    void aFinishedSessionShowsInTheDashboardAndInHistoryWithItsNote() throws Exception {
        if (channel.health() != AdapterHealth.LIVE) channel.setChannel(AdapterHealth.LIVE);
        WsClient a = WsClient.connect(port, "tok-sana", -1);
        a.cmd("{\"cmd\":\"set_presence\",\"state\":\"ONLINE\"}");
        String ext = "c-" + UUID.randomUUID().toString().substring(0, 6);
        channel.sink.offer(ext, "Lina Stats", "asks about love");
        String sid = a.waitFor("request_offered", 2000).path("sessionId").asText();
        a.cmd("{\"cmd\":\"claim\",\"sessionId\":\"" + sid + "\"}");
        channel.sink.clientMessage(ext, "hello are you there", java.time.Instant.now());
        Thread.sleep(300);
        a.cmd("{\"cmd\":\"send_message\",\"sessionId\":\"" + sid + "\",\"clientMsgId\":\"s1\",\"text\":\"yes i am here\"}");
        a.waitFor("session_over", 5000);
        a.cmd("{\"cmd\":\"save_note\",\"sessionId\":\"" + sid + "\",\"text\":\"asked about love\",\"mood\":\"hopeful\"}");
        a.waitFor("session_ended", 2000);

        JsonNode stats = get("tok-sana", "/me/stats");
        assertThat(stats.path("today").path("sessions").asInt()).isGreaterThanOrEqualTo(1);
        assertThat(stats.path("days")).hasSize(7);
        assertThat(stats.path("weekSessions").asInt()).isGreaterThanOrEqualTo(1);

        JsonNode hist = get("tok-sana", "/me/history");
        JsonNode lina = null;
        for (JsonNode c : hist) if ("Lina Stats".equals(c.path("client").asText())) lina = c;
        assertThat(lina).isNotNull();
        JsonNode s0 = lina.path("sessions").get(0);
        assertThat(s0.path("note").asText()).isEqualTo("asked about love");
        assertThat(s0.has("messages")).as("closed conversations are not served in the history").isFalse();
        assertThat(hist.get(0).path("market").asText()).isEqualTo("Nebula");
        assertThat(get("tok-karim", "/me/history").toString()).doesNotContain("Lina Stats");
    }

    private JsonNode put(String token, String path, String json) throws Exception {
        HttpResponse<String> r = HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).header("authorization", "Bearer " + token)
                .header("content-type", "application/json").PUT(HttpRequest.BodyPublishers.ofString(json)).build(), HttpResponse.BodyHandlers.ofString());
        assertThat(r.statusCode()).isEqualTo(200);
        return new ObjectMapper().readTree(r.body());
    }

    @Test
    void theClientFileIsStoredPerAdvisorAndNeverSeenByAnother() throws Exception {
        if (channel.health() != AdapterHealth.LIVE) channel.setChannel(AdapterHealth.LIVE);
        repo.clientId("acc-1", "Noor File");
        put("tok-amira", "/me/clients/Noor%20File/file", "{\"note\":\"likes short answers\",\"facts\":[\"has a cousin\",\"moving in May\"],\"rel\":[{\"name\":\"Sam\",\"rel\":\"Cousin\",\"age\":31}],\"birth\":{\"date\":\"1990-03-14\",\"time\":\"06:40\",\"place\":\"Tunis\"}}");
        JsonNode f = get("tok-amira", "/me/clients/noor%20file/file");
        assertThat(f.path("birth").path("place").asText()).isEqualTo("Tunis");
        assertThat(f.path("birth").path("date").asText()).isEqualTo("1990-03-14");
        assertThat(get("tok-karim", "/me/clients/Noor%20File/file").path("birth").path("place").asText()).isEmpty();
        assertThat(f.path("note").asText()).isEqualTo("likes short answers");
        assertThat(f.path("facts")).hasSize(2);
        assertThat(f.path("rel").get(0).path("age").asInt()).isEqualTo(31);
        assertThat(get("tok-karim", "/me/clients/Noor%20File/file").path("facts")).isEmpty();
        put("tok-amira", "/me/clients/Noor%20File/file", "{\"note\":\"\",\"facts\":[],\"rel\":[]}");
        assertThat(get("tok-amira", "/me/clients/Noor%20File/file").path("facts")).isEmpty();
    }

    @Test
    void anAdvisorKeepsHerOwnPreferences() throws Exception {
        put("tok-amira", "/me/prefs", "{\"prompts\":{\"style\":\"short\"},\"speed\":{\"adv\":90}}");
        assertThat(get("tok-amira", "/me/prefs").path("prompts").path("style").asText()).isEqualTo("short");
        assertThat(get("tok-karim", "/me/prefs").has("prompts")).isFalse();
    }
}
