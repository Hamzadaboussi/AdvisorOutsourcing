package com.advisor.platform.core;

import com.advisor.platform.adapter.AdapterRegistry;
import com.advisor.platform.adapter.ChannelAdapter;
import java.time.Clock;
import java.util.Collection;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

/**
 * Keeps the marketplace's own status in step with the advisors' status in this platform. The
 * marketplace only routes new requests to a reader who is online there, so when every advisor is
 * paused or offline here, the reader is paused or offline there too.
 */
@Service
public class AvailabilityService {
    private static final Logger log = LoggerFactory.getLogger(AvailabilityService.class);
    private final PresenceService presence;
    private final AdapterRegistry adapters;
    private volatile String last;

    private final JdbcClient jdbc;
    private final Clock clock;

    public AvailabilityService(PresenceService presence, AdapterRegistry adapters, JdbcClient jdbc, Clock clock, ScheduledThreadPoolExecutor scheduler) {
        this.presence = presence;
        this.adapters = adapters;
        this.jdbc = jdbc;
        this.clock = clock;
        // every 30 seconds: say it again to the marketplace (a lost message must not leave the reader offline for good) and write a heartbeat for the audit
        scheduler.scheduleWithFixedDelay(this::tick, 30, 30, TimeUnit.SECONDS);
    }

    private void tick() {
        try {
            String want = combine(presence.snapshot().values());
            for (ChannelAdapter a : adapters.all()) {
                try { a.setAvailability(want); } catch (RuntimeException ex) { /* tried again in 30 seconds */ }
            }
            String states = jdbc.sql("SELECT state, COUNT(*) AS n FROM session WHERE state IN ('OFFERED','ACTIVE') GROUP BY state").query((rs, i) -> rs.getString("state") + "=" + rs.getLong("n")).list().toString();
            String health = adapters.all().stream().map(a -> a.channel() + ":" + a.health()).toList().toString();
            jdbc.sql("INSERT INTO ai_event (ts, source, kind, level, detail) VALUES (:ts, 'SERVER', 'heartbeat', 'INFO', :d)")
                    .param("ts", java.sql.Timestamp.from(clock.instant()))
                    .param("d", ("reader wanted " + want + ", advisors " + presence.snapshot() + ", channels " + health + ", frames from the channel " + adapters.all().stream().map(ChannelAdapter::frameCounts).toList() + ", sessions " + states))
                    .update();
        } catch (RuntimeException e) { /* a heartbeat must never break anything */ }
    }

    /** Online if any advisor is online, else busy if any is full, else paused if any is paused, else offline. */
    static String combine(Collection<String> states) {
        for (String want : new String[] {"ONLINE", "BUSY", "PAUSED"}) if (states.contains(want)) return want;
        return "OFFLINE";
    }

    @EventListener
    public void onPresence(PresenceService.PresenceChanged e) {
        String now = combine(presence.snapshot().values());
        if (now.equals(last)) return;
        last = now;
        for (ChannelAdapter a : adapters.all()) {
            try { a.setAvailability(now); } catch (RuntimeException ex) { log.warn("could not set availability on {}: {}", a.channel(), ex.getMessage()); }
        }
        log.info("marketplace availability is now {}", now);
    }
}
