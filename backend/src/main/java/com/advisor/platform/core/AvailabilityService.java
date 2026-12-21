package com.advisor.platform.core;

import com.advisor.platform.adapter.AdapterRegistry;
import com.advisor.platform.adapter.ChannelAdapter;
import java.util.Collection;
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

    public AvailabilityService(PresenceService presence, AdapterRegistry adapters) {
        this.presence = presence;
        this.adapters = adapters;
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
