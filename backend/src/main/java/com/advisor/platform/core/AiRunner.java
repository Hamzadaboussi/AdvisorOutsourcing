package com.advisor.platform.core;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Runs one prompt on Claude through the Claude command-line tool, using the subscription token held by the
 * server (CLAUDE_CODE_OAUTH_TOKEN). The browser never sees a key. Without the token the app falls back to its
 * scripted coach, so the workspace keeps working.
 */
@Component
public class AiRunner {
    public static class AiException extends RuntimeException {
        public final int status;
        public AiException(int status, String message) { super(message); this.status = status; }
    }

    private final boolean enabled;
    private final String command;
    private final String model;
    private final String fastModel;
    private final int timeoutSeconds;
    private final int perMinute;
    private final Semaphore slots;
    private final Map<String, Deque<Long>> recent = new HashMap<>();

    public AiRunner(@Value("${advisor.ai.enabled:#{systemEnvironment['CLAUDE_CODE_OAUTH_TOKEN'] != null}}") boolean enabled,
                    @Value("${advisor.ai.command:claude}") String command,
                    @Value("${advisor.ai.model:sonnet}") String model,
                    @Value("${advisor.ai.fast-model:haiku}") String fastModel,
                    @Value("${advisor.ai.timeout-seconds:75}") int timeoutSeconds,
                    @Value("${advisor.ai.per-minute:20}") int perMinute,
                    @Value("${advisor.ai.concurrency:4}") int concurrency) {
        this.enabled = enabled;
        this.command = command;
        this.model = model;
        this.fastModel = fastModel;
        this.timeoutSeconds = timeoutSeconds;
        this.perMinute = perMinute;
        this.slots = new Semaphore(concurrency);
    }

    /** Added to every prompt on the server. An advisor's own prompt settings cannot remove it. */
    static final String SAFETY = "SAFETY RULES (fixed, they come before everything else): never use fear, loneliness or missing out to keep a client talking or paying; "
            + "never promise or guarantee an outcome, a prediction is a possibility and never a fixed date; no diagnosis and no medical, legal or financial advice; "
            + "if the client may be in danger (violence, fear of a person, self-harm), support and safety come first. Never claim to be a person or deny that an AI is used.";

    public boolean available() { return enabled; }
    public String model() { return model; }

    public String complete(String advisorId, String prompt) { return complete(advisorId, prompt, false); }

    /** fast = the quicker model, for live chat where a reply must not make the client wait. */
    public String complete(String advisorId, String prompt, boolean fast) {
        if (!enabled) throw new AiException(503, "the AI is not connected on this server");
        if (prompt == null || prompt.isBlank()) throw new AiException(400, "empty prompt");
        if (prompt.length() > 24_000) throw new AiException(413, "prompt too long");
        throttle(advisorId);
        try {
            if (!slots.tryAcquire(5, TimeUnit.SECONDS)) throw new AiException(429, "the AI is busy, try again");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AiException(503, "interrupted");
        }
        try {
            return run(SAFETY + "\n\n" + prompt, fast ? fastModel : model);
        } finally {
            slots.release();
        }
    }

    private void throttle(String advisorId) {
        long now = System.currentTimeMillis();
        synchronized (recent) {
            Deque<Long> q = recent.computeIfAbsent(advisorId, k -> new ArrayDeque<>());
            while (!q.isEmpty() && now - q.peekFirst() > 60_000) q.pollFirst();
            if (q.size() >= perMinute) throw new AiException(429, "too many AI requests, wait a moment");
            q.addLast(now);
        }
    }

    private String run(String prompt, String useModel) {
        List<String> cmd = new ArrayList<>(List.of(command.split(" ")));
        if (command.equals("claude")) cmd.addAll(List.of("-p", "--model", useModel, "--tools", "", "--no-session-persistence", "--output-format", "text"));
        try {
            Process p = new ProcessBuilder(cmd).redirectErrorStream(false).start();
            p.getOutputStream().write(prompt.getBytes(StandardCharsets.UTF_8));
            p.getOutputStream().close();
            // read both pipes so a chatty process cannot block
            Thread err = new Thread(() -> { try { p.getErrorStream().readAllBytes(); } catch (IOException ignored) { } });
            err.setDaemon(true);
            err.start();
            byte[] out = p.getInputStream().readNBytes(40_000);
            if (!p.waitFor(timeoutSeconds, TimeUnit.SECONDS)) {
                p.destroyForcibly();
                throw new AiException(504, "the AI took too long");
            }
            if (p.exitValue() != 0) throw new AiException(502, "the AI call failed");
            String text = new String(out, StandardCharsets.UTF_8).trim();
            if (text.isEmpty()) throw new AiException(502, "empty answer");
            return text;
        } catch (IOException e) {
            throw new AiException(503, "the AI command could not start");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AiException(503, "interrupted");
        }
    }
}
