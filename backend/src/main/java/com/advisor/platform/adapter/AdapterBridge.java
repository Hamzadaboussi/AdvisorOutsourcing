package com.advisor.platform.adapter;

import com.advisor.platform.core.MessageService;
import com.advisor.platform.core.Props;
import com.advisor.platform.core.Reconciler;
import com.advisor.platform.core.SessionService;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/** Connects each adapter's reports to the core, and starts the adapters once the app is ready. */
@Component
public class AdapterBridge {
    private static final Logger log = LoggerFactory.getLogger(AdapterBridge.class);

    private final AdapterRegistry registry;
    private final SessionService sessions;
    private final MessageService messages;
    private final Props props;
    private final ScheduledThreadPoolExecutor scheduler;
    private final Reconciler reconciler;
    private final Map<String, ScheduledFuture<?>> lostTimers = new ConcurrentHashMap<>();

    public AdapterBridge(AdapterRegistry registry, SessionService sessions, MessageService messages, Props props,
                         ScheduledThreadPoolExecutor scheduler, @org.springframework.context.annotation.Lazy Reconciler reconciler) {
        this.reconciler = reconciler;
        this.registry = registry;
        this.sessions = sessions;
        this.messages = messages;
        this.props = props;
        this.scheduler = scheduler;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void startAll() {
        for (ChannelAdapter a : registry.all()) {
            a.start(sinkFor(a.accountId()));
            log.info("adapter {} started for account {}", a.channel(), a.accountId());
        }
        // A failed send marks the channel RECOVERING here while the adapter still believes it is LIVE, so it never
        // reports a change. This keeps both in step: whenever they differ, the adapter's own view wins and, on LIVE,
        // the held messages go out.
        scheduler.scheduleWithFixedDelay(this::heal, 2, 2, TimeUnit.SECONDS);
    }

    void heal() {
        try {
            for (ChannelAdapter a : registry.all()) {
                AdapterHealth own = a.health();
                if (registry.health(a.accountId()) != own) onChannelState(a.accountId(), own);
            }
        } catch (RuntimeException e) {
            log.warn("channel check failed: {}", e.toString());
        }
    }

    public AdapterSink sinkFor(String accountId) {
        return new AdapterSink() {
            public void offer(String ext, String name, String hint) { sessions.offer(accountId, ext, name, hint); }
            public void clientMessage(String ext, String text, Instant ts) { messages.clientMessage(accountId, ext, text, ts); }
            public void clientTyping(String ext, boolean typing) { messages.clientTyping(accountId, ext, typing); }
            public void clientEnded(String ext) { sessions.clientEnded(accountId, ext); }
            public void clientBoughtTime(String ext, long extraMs) { sessions.extend(accountId, ext, extraMs); }
            public void channelState(AdapterHealth state) { onChannelState(accountId, state); }
            public void clientMessage(String ext, String text, Instant ts, int ordinal) { messages.clientMessage(accountId, ext, text, ts, ordinal); }
            public void siteStarted(String ext) { sessions.siteStarted(accountId, ext); }
            public void siteClosed(String ext) { sessions.siteClosed(accountId, ext); }
            public void thread(String ext, String state, List<ThreadMsg> msgs) { reconciler.onThread(accountId, ext, state, msgs); }
            public void snapshot(List<SiteRequest> requests, List<SiteChat> chats) { reconciler.onSnapshot(accountId, requests, chats); }
        };
    }

    void onChannelState(String accountId, AdapterHealth state) {
        boolean changed = registry.set(accountId, state);
        if (!changed) return;
        if (state == AdapterHealth.LIVE) {
            ScheduledFuture<?> t = lostTimers.remove(accountId);
            if (t != null) t.cancel(false);
            int n = messages.flushQueued(accountId);
            if (n > 0) log.info("channel {} recovered, {} held messages sent", accountId, n);
            reconciler.checkAccount(accountId); // whatever happened while we were blind: compare with the page
        } else {
            lostTimers.computeIfAbsent(accountId, k -> scheduler.schedule(() -> {
                lostTimers.remove(accountId);
                if (registry.health(accountId) != AdapterHealth.LIVE) sessions.channelLost(accountId);
            }, props.channelLostMs(), TimeUnit.MILLISECONDS));
        }
    }
}
