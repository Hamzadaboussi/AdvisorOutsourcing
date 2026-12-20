package com.advisor.platform.core;

import com.advisor.platform.store.EventStore;
import com.advisor.platform.store.SessionRepo;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;

/**
 * What an advisor looks like to everyone else. The declared state comes from the advisor
 * (online, paused, offline); the effective state adds what the server knows: no connection
 * means offline, and a full workload means busy.
 */
@Service
public class PresenceService {
    public record PresenceChanged(String advisorId, String state) {}

    private final EventStore events;
    private final SessionRepo sessions;
    private final Props props;
    private final ScheduledThreadPoolExecutor scheduler;
    private final ApplicationEventPublisher publisher;

    private final Map<String, String> declared = new ConcurrentHashMap<>();
    private final Map<String, Integer> connections = new ConcurrentHashMap<>();
    private final Map<String, String> lastEmitted = new ConcurrentHashMap<>();
    private final Map<String, ScheduledFuture<?>> graceTimers = new ConcurrentHashMap<>();

    public PresenceService(EventStore events, SessionRepo sessions, Props props,
                           ScheduledThreadPoolExecutor scheduler, ApplicationEventPublisher publisher) {
        this.events = events;
        this.sessions = sessions;
        this.props = props;
        this.scheduler = scheduler;
        this.publisher = publisher;
    }

    public String effective(String advisorId) {
        if (connections.getOrDefault(advisorId, 0) <= 0) return "OFFLINE";
        String d = declared.getOrDefault(advisorId, "OFFLINE");
        if (!"ONLINE".equals(d)) return d;
        return sessions.activeCount(advisorId) >= props.maxActivePerAdvisor() ? "BUSY" : "ONLINE";
    }

    public void connected(String advisorId) {
        connections.merge(advisorId, 1, Integer::sum);
        ScheduledFuture<?> t = graceTimers.remove(advisorId);
        if (t != null) t.cancel(false);
        refresh(advisorId);
    }

    public void disconnected(String advisorId) {
        int left = connections.merge(advisorId, -1, Integer::sum);
        if (left > 0) return;
        connections.remove(advisorId);
        refresh(advisorId);
        // Give a dropped advisor a short grace period to reconnect before forgetting his declared state.
        graceTimers.put(advisorId, scheduler.schedule(() -> {
            if (connections.getOrDefault(advisorId, 0) <= 0) {
                declared.put(advisorId, "OFFLINE");
                refresh(advisorId);
            }
        }, props.presenceGraceMs(), TimeUnit.MILLISECONDS));
    }

    public void set(String advisorId, String state) {
        if (!java.util.Set.of("ONLINE", "PAUSED", "OFFLINE").contains(state)) {
            throw new CommandException("BAD_STATE", "Unknown presence state: " + state);
        }
        if ("OFFLINE".equals(state) && sessions.activeCount(advisorId) > 0) {
            throw new CommandException("HAS_LIVE_SESSIONS", "Finish your live sessions before going offline.");
        }
        declared.put(advisorId, state);
        refresh(advisorId);
    }

    /** Recompute and emit when the visible state changed. Call after anything that changes the workload. */
    public void refresh(String advisorId) {
        String now = effective(advisorId);
        String before = lastEmitted.put(advisorId, now);
        if (!now.equals(before)) {
            events.append("presence", EventStore.advisor(advisorId), null, Map.of("advisorId", advisorId, "state", now));
            publisher.publishEvent(new PresenceChanged(advisorId, now));
        }
    }

    public java.util.List<String> onlineAdvisors() {
        return connections.keySet().stream().filter(a -> "ONLINE".equals(effective(a))).toList();
    }

    public Map<String, String> snapshot() {
        Map<String, String> m = new java.util.TreeMap<>();
        for (String a : connections.keySet()) m.put(a, effective(a));
        return m;
    }
}
