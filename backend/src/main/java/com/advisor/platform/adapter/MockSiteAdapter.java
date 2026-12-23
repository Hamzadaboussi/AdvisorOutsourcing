package com.advisor.platform.adapter;

import com.advisor.platform.core.Props;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Talks to the mock marketplace site over its agent socket. It stands in for the real scraping
 * adapter: same events in, same commands out, and the same failure modes (drops, silence, restarts).
 */
@Component
@ConditionalOnProperty(prefix = "advisor.mock-site", name = "enabled", havingValue = "true")
public class MockSiteAdapter implements ChannelAdapter {
    private static final Logger log = LoggerFactory.getLogger(MockSiteAdapter.class);
    private static final long PONG_TIMEOUT_MS = 12_000;
    private static final long DOWN_AFTER_MS = 15_000;

    private final Props props;
    private final ObjectMapper om;
    private final ScheduledThreadPoolExecutor scheduler;
    private final HttpClient http = HttpClient.newHttpClient();
    private final AtomicBoolean connecting = new AtomicBoolean(false);
    /** Everything reported to the core runs here, in order, never on the socket's own thread: a report may
     *  trigger sends that wait for the site's confirmation, and that confirmation arrives on the socket thread. */
    private final java.util.concurrent.ExecutorService sinkExec = java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "mock-site-sink");
        t.setDaemon(true);
        return t;
    });

    private final java.util.Map<String, CompletableFuture<Void>> pending = new ConcurrentHashMap<>();

    private volatile AdapterSink sink;
    private volatile String availability; // what the platform last asked for; sent again whenever the channel reconnects
    private volatile WebSocket ws;
    private volatile AdapterHealth health = AdapterHealth.DOWN;
    private volatile boolean stopped;
    private volatile long lastPong;
    private volatile long disconnectedSince = System.currentTimeMillis();
    private volatile int attempts;

    public MockSiteAdapter(Props props, ObjectMapper om, ScheduledThreadPoolExecutor scheduler) {
        this.props = props;
        this.om = om;
        this.scheduler = scheduler;
    }

    public String channel() { return "mock-nebula"; }
    public String accountId() { return props.mockSite().accountId(); }
    public AdapterHealth health() { return health; }

    public void start(AdapterSink sink) {
        this.sink = sink;
        stopped = false;
        connect();
        scheduler.scheduleWithFixedDelay(this::watchdog, 2, 2, TimeUnit.SECONDS);
    }

    public void stop() {
        stopped = true;
        WebSocket w = ws;
        if (w != null) w.sendClose(WebSocket.NORMAL_CLOSURE, "bye");
    }

    // ------------------------------------------------------------- commands

    public void accept(String ext) { send("accept", ext, null, null, null); }
    public void setTyping(String ext, boolean typing) { send("typing", ext, null, typing, null); }
    public void hangUp(String ext) { send("hangup", ext, null, null, null); }

    private final java.util.concurrent.ConcurrentHashMap<String, Long> counts = new java.util.concurrent.ConcurrentHashMap<>();
    @Override
    public java.util.Map<String, Long> frameCounts() { return new java.util.TreeMap<>(counts); }

    @Override
    public void setAvailability(String state) {
        availability = state;
        try {
            WebSocket w = ws;
            if (w != null) w.sendText(om.createObjectNode().put("t", "avail").put("state", state).toString(), true).get(2, TimeUnit.SECONDS);
        } catch (Exception e) {
            log.debug("availability {} will be sent when the channel is back: {}", state, e.getMessage());
        }
    }
    public void requestSync(String ext) {
        try {
            send("sync", ext, null, null, null);
        } catch (IllegalStateException ignored) {
            // channel is down: the next check after recovery will do it
        }
    }

    /** Waits for the site to confirm the message; the message id lets the site ignore a repeat. */
    public void sendMessage(String ext, String messageId, String text) {
        CompletableFuture<Void> done = new CompletableFuture<>();
        pending.put(messageId, done);
        try {
            send("send", ext, text, null, messageId);
            done.get(8, TimeUnit.SECONDS);
        } catch (IllegalStateException e) {
            throw e;
        } catch (java.util.concurrent.ExecutionException e) {
            if (e.getCause() instanceof IllegalArgumentException iae) throw iae; // the site refused it: do not retry
            throw new IllegalStateException("send failed: " + e.getCause(), e);
        } catch (Exception e) {
            throw new IllegalStateException("no confirmation from the site: " + e.getMessage(), e);
        } finally {
            pending.remove(messageId);
        }
    }

    private void send(String t, String ext, String text, Boolean on, String cid) {
        WebSocket w = ws;
        if (w == null) throw new IllegalStateException("channel is down");
        ObjectNode n = om.createObjectNode().put("t", t);
        if (ext != null) n.put("ext", ext);
        if (text != null) n.put("text", text);
        if (on != null) n.put("on", on);
        if (cid != null) n.put("cid", cid);
        try {
            w.sendText(n.toString(), true).get(2, TimeUnit.SECONDS);
        } catch (Exception e) {
            throw new IllegalStateException("send failed: " + e.getMessage(), e);
        }
    }

    // ----------------------------------------------------------- connection

    private void connect() {
        if (stopped || !connecting.compareAndSet(false, true)) return;
        http.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(3))
                .buildAsync(URI.create(props.mockSite().url()), new Listener())
                .whenComplete((w, err) -> {
                    connecting.set(false);
                    if (err != null) {
                        log.debug("mock site not reachable: {}", err.toString());
                        onLost();
                    }
                });
    }

    private void onLost() {
        WebSocket w = ws;
        ws = null;
        if (w != null) {
            try { w.abort(); } catch (Exception ignored) { }
        }
        if (health == AdapterHealth.LIVE) {
            disconnectedSince = System.currentTimeMillis();
            report(AdapterHealth.RECOVERING);
        }
        if (stopped) return;
        long backoff = Math.min(8000, 500L << Math.min(attempts++, 4));
        scheduler.schedule(this::connect, backoff, TimeUnit.MILLISECONDS);
    }

    private void report(AdapterHealth h) {
        if (h == health) return;
        health = h;
        AdapterSink s = sink;
        if (s != null) sinkExec.execute(() -> s.channelState(h));
    }

    private void watchdog() {
        if (stopped) return;
        WebSocket w = ws;
        long now = System.currentTimeMillis();
        if (w != null) {
            try {
                w.sendText("{\"t\":\"ping\"}", true);
            } catch (Exception ignored) { }
            if (now - lastPong > PONG_TIMEOUT_MS) {
                log.warn("mock site silent for {} ms, reconnecting", now - lastPong);
                onLost();
            }
        } else if (health == AdapterHealth.RECOVERING && now - disconnectedSince > DOWN_AFTER_MS) {
            report(AdapterHealth.DOWN);
        }
    }

    private class Listener implements WebSocket.Listener {
        private final StringBuilder buf = new StringBuilder();

        @Override
        public void onOpen(WebSocket w) {
            ws = w;
            attempts = 0;
            lastPong = System.currentTimeMillis();
            w.sendText("{\"t\":\"ping\"}", true); // LIVE is declared when the site answers, not when the socket opens
            String a = availability;
            if (a != null) w.sendText(om.createObjectNode().put("t", "avail").put("state", a).toString(), true);
            w.request(1);
        }

        @Override
        public CompletionStage<?> onText(WebSocket w, CharSequence data, boolean last) {
            buf.append(data);
            if (last) {
                String json = buf.toString();
                buf.setLength(0);
                try {
                    var tree = om.readTree(json);
                    counts.merge(tree.path("t").asText("?"), 1L, Long::sum);
                    handle(tree);
                } catch (Exception e) {
                    log.warn("bad frame from mock site: {}", e.toString());
                }
            }
            w.request(1);
            return null;
        }

        @Override
        public CompletionStage<?> onClose(WebSocket w, int code, String reason) {
            if (ws == w) onLost();
            return null;
        }

        @Override
        public void onError(WebSocket w, Throwable error) {
            if (ws == w) onLost();
        }
    }

    private void handle(JsonNode n) {
        String t = n.path("t").asText();
        String ext = n.path("ext").asText(null);
        AdapterSink s = sink;
        if (s == null) return;
        switch (t) {
            case "pong" -> {
                lastPong = System.currentTimeMillis();
                report(AdapterHealth.LIVE);
            }
            case "sent" -> {
                CompletableFuture<Void> f = pending.get(n.path("cid").asText());
                if (f != null) f.complete(null);
            }
            case "rejected" -> {
                CompletableFuture<Void> f = pending.get(n.path("cid").asText());
                if (f != null) f.completeExceptionally(new IllegalArgumentException(n.path("reason").asText("rejected")));
            }
            case "offer" -> sinkExec.execute(() -> s.offer(ext, n.path("name").asText("Client"), n.path("hint").asText("")));
            case "msg" -> sinkExec.execute(() -> s.clientMessage(ext, n.path("text").asText(""), n.hasNonNull("ts") ? Instant.parse(n.get("ts").asText()) : null, n.path("n").asInt(0)));
            case "started" -> sinkExec.execute(() -> s.siteStarted(ext));
            case "closed" -> sinkExec.execute(() -> s.siteClosed(ext));
            case "thread" -> {
                java.util.List<AdapterSink.ThreadMsg> msgs = new java.util.ArrayList<>();
                for (JsonNode m : n.path("msgs")) msgs.add(new AdapterSink.ThreadMsg(m.path("from").asText(), m.path("text").asText("")));
                sinkExec.execute(() -> s.thread(ext, n.path("state").asText(""), msgs));
            }
            case "snapshot" -> {
                java.util.List<AdapterSink.SiteRequest> reqs = new java.util.ArrayList<>();
                for (JsonNode r : n.path("requests")) reqs.add(new AdapterSink.SiteRequest(r.path("ext").asText(), r.path("name").asText("Client"), r.path("hint").asText("")));
                java.util.List<AdapterSink.SiteChat> chats = new java.util.ArrayList<>();
                for (JsonNode c : n.path("chats")) chats.add(new AdapterSink.SiteChat(c.path("ext").asText(), c.path("state").asText("")));
                sinkExec.execute(() -> s.snapshot(reqs, chats));
            }
            case "typing" -> sinkExec.execute(() -> s.clientTyping(ext, n.path("on").asBoolean()));
            case "end" -> sinkExec.execute(() -> s.clientEnded(ext));
            case "buy" -> sinkExec.execute(() -> s.clientBoughtTime(ext, n.path("ms").asLong(300_000)));
            default -> log.debug("ignored frame {}", t);
        }
    }
}
