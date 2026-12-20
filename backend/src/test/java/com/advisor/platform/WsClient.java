package com.advisor.platform;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.util.List;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

/** A minimal advisor client for tests: collects frames, sends commands, waits for acks. */
public class WsClient implements WebSocket.Listener {
    private static final ObjectMapper OM = new ObjectMapper();
    public final List<JsonNode> frames = new CopyOnWriteArrayList<>();
    private final StringBuilder buf = new StringBuilder();
    private final AtomicInteger ids = new AtomicInteger();
    private WebSocket ws;
    private final List<String> claimed = new CopyOnWriteArrayList<>();
    /** like the real app: confirm every request and message it displays */
    public volatile boolean autoAck = true;
    private final Object sendLock = new Object();

    public static WsClient connect(int port, String token, long since) throws Exception {
        WsClient c = new WsClient();
        c.ws = HttpClient.newHttpClient().newWebSocketBuilder()
                .buildAsync(URI.create("ws://localhost:" + port + "/ws?token=" + token + "&since=" + since), c).get();
        Wait.until("hello", 3000, () -> c.find("hello") != null);
        return c;
    }

    @Override public void onOpen(WebSocket w) { w.request(1); }

    @Override
    public CompletionStage<?> onText(WebSocket w, CharSequence data, boolean last) {
        buf.append(data);
        if (last) {
            try {
                JsonNode f = OM.readTree(buf.toString());
                frames.add(f);
                String type = f.path("type").asText();
                if (autoAck && type.equals("request_offered")) ack("offer", f.path("sessionId").asText());
                if (autoAck && type.equals("message_in")) ack("message", f.path("messageId").asText());
            } catch (Exception e) { throw new RuntimeException(e); }
            buf.setLength(0);
        }
        w.request(1);
        return null;
    }

    /** The screen confirms it displayed something (fire and forget, like the real app). */
    private void ack(String kind, String ref) {
        String json = "{\"id\":\"a" + ids.incrementAndGet() + "\",\"cmd\":\"ack\",\"kind\":\"" + kind + "\",\"ref\":\"" + ref + "\"}";
        synchronized (sendLock) { try { ws.sendText(json, true).get(); } catch (Exception ignored) { } }
    }

    public JsonNode find(String type) {
        for (JsonNode f : frames) if (type.equals(f.path("type").asText())) return f;
        return null;
    }

    public List<JsonNode> all(String type) {
        return frames.stream().filter(f -> type.equals(f.path("type").asText())).toList();
    }

    public JsonNode waitFor(String type, long timeoutMs) {
        Wait.until("event " + type, timeoutMs, () -> find(type) != null);
        return find(type);
    }

    public JsonNode waitForNew(String type, int alreadySeen, long timeoutMs) {
        Wait.until("event " + type + " #" + (alreadySeen + 1), timeoutMs, () -> all(type).size() > alreadySeen);
        return all(type).get(alreadySeen);
    }

    /** Sends a command and returns its ack. */
    public JsonNode cmd(String json) throws Exception {
        String id = "c" + ids.incrementAndGet();
        String framed = json.replaceFirst("\\{", "{\"id\":\"" + id + "\",");
        synchronized (sendLock) { ws.sendText(framed, true).get(); }
        Wait.until("ack " + id, 3000, () -> frames.stream().anyMatch(f -> id.equals(f.path("ack").asText())));
        JsonNode ack = frames.stream().filter(f -> id.equals(f.path("ack").asText())).findFirst().orElseThrow();
        if (ack.path("ok").asBoolean() && json.contains("\"claim\"")) {
            claimed.add(com.advisor.platform.WsClient.sessionIdOf(json));
        }
        return ack;
    }

    static String sessionIdOf(String json) {
        try { return OM.readTree(json).path("sessionId").asText(); } catch (Exception e) { return ""; }
    }

    public long lastSeq() {
        return frames.stream().filter(f -> f.has("seq")).mapToLong(f -> f.get("seq").asLong()).max().orElse(0);
    }

    /** Leaves nothing behind: hangs up the sessions this client claimed so the next test starts clean. */
    public void close() {
        for (String sid : claimed) {
            try { cmd("{\"cmd\":\"hang_up\",\"sessionId\":\"" + sid + "\"}"); } catch (Exception ignored) { }
        }
        ws.sendClose(WebSocket.NORMAL_CLOSURE, "bye");
    }
}
