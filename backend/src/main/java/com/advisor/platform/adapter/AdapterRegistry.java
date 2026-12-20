package com.advisor.platform.adapter;

import com.advisor.platform.store.EventStore;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;

/** Knows which adapter serves which account and what state each channel is in. */
@Service
public class AdapterRegistry {
    private final Map<String, ChannelAdapter> byAccount = new ConcurrentHashMap<>();
    private final Map<String, AdapterHealth> health = new ConcurrentHashMap<>();
    private final Map<String, Object> locks = new ConcurrentHashMap<>();
    private final EventStore events;
    private final Clock clock;

    public AdapterRegistry(List<ChannelAdapter> adapters, EventStore events, Clock clock) {
        this.events = events;
        this.clock = clock;
        for (ChannelAdapter a : adapters) {
            byAccount.put(a.accountId(), a);
            health.put(a.accountId(), AdapterHealth.DOWN);
        }
    }

    public List<ChannelAdapter> all() { return List.copyOf(byAccount.values()); }

    public ChannelAdapter adapter(String accountId) {
        ChannelAdapter a = byAccount.get(accountId);
        if (a == null) throw new IllegalStateException("no adapter for account " + accountId);
        return a;
    }

    public AdapterHealth health(String accountId) {
        return health.getOrDefault(accountId, AdapterHealth.DOWN);
    }

    /** One lock per account keeps outgoing messages in order while a queue is flushed. */
    public Object lock(String accountId) {
        return locks.computeIfAbsent(accountId, k -> new Object());
    }

    /** Returns true when the state actually changed. */
    public boolean set(String accountId, AdapterHealth state) {
        AdapterHealth before = health.put(accountId, state);
        if (state == before) return false;
        events.append("channel_state", EventStore.ALL, null,
                Map.of("accountId", accountId, "state", state.name(), "since", clock.instant().toString()));
        return true;
    }

    public Map<String, AdapterHealth> snapshot() { return Map.copyOf(health); }
}
