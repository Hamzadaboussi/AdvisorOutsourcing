package com.advisor.platform.ws;

import com.advisor.platform.core.Principal;
import com.advisor.platform.store.EventStore;
import com.advisor.platform.store.EventStore.Event;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;

/** Holds the open sockets and pushes each stored event to the ones allowed to see it, in order. */
@Component
public class SocketHub {
    private static final Logger log = LoggerFactory.getLogger(SocketHub.class);

    /** One connected client. Live events wait in `pending` until the replay has been sent. */
    public static final class Conn {
        final WebSocketSession raw;
        final WebSocketSession out;
        final Principal who;
        private final List<Event> pending = new ArrayList<>();
        private boolean ready;
        private long lastSent;

        Conn(WebSocketSession raw, Principal who) {
            this.raw = raw;
            this.out = new ConcurrentWebSocketSessionDecorator(raw, 5000, 512 * 1024);
            this.who = who;
        }

        public Principal who() { return who; }
    }

    private final Set<Conn> conns = ConcurrentHashMap.newKeySet();
    private final Map<String, Conn> bySession = new ConcurrentHashMap<>();
    private final EventStore store;
    private final ObjectMapper om;

    public SocketHub(EventStore store, ObjectMapper om) {
        this.store = store;
        this.om = om;
    }

    public Conn register(WebSocketSession s, Principal who) {
        Conn c = new Conn(s, who);
        conns.add(c);
        bySession.put(s.getId(), c);
        return c;
    }

    public Conn find(WebSocketSession s) { return bySession.get(s.getId()); }

    public void remove(WebSocketSession s) {
        Conn c = bySession.remove(s.getId());
        if (c != null) conns.remove(c);
    }

    public int count() { return conns.size(); }

    /** Replay what the client missed, then go live without gaps or reordering. */
    public void replayThenLive(Conn c, long since) {
        synchronized (c) {
            long last = since;
            for (Event e : store.since(since, c.who.admin(), c.who.id())) {
                sendEvent(c, e);
                last = Math.max(last, e.seq());
            }
            for (Event e : c.pending) {
                if (e.seq() > last) {
                    sendEvent(c, e);
                    last = e.seq();
                }
            }
            c.pending.clear();
            c.lastSent = last;
            c.ready = true;
        }
    }

    @EventListener
    public void onAppended(EventStore.Appended a) {
        Event e = a.event();
        for (Conn c : conns) {
            if (!visible(c.who, e)) continue;
            synchronized (c) {
                if (!c.ready) c.pending.add(e);
                else if (e.seq() > c.lastSent) {
                    sendEvent(c, e);
                    c.lastSent = e.seq();
                }
            }
        }
    }

    static boolean visible(Principal who, Event e) {
        if (who.admin()) return true;
        return EventStore.ALL.equals(e.audience()) || EventStore.advisor(who.id()).equals(e.audience());
    }

    public void sendEvent(Conn c, Event e) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("seq", e.seq());
        m.put("ts", e.ts().toString());
        m.put("type", e.type());
        m.putAll(e.payload());
        sendRaw(c, m);
    }

    public void sendRaw(Conn c, Map<String, Object> frame) {
        try {
            c.out.sendMessage(new TextMessage(om.writeValueAsString(frame)));
        } catch (Exception ex) {
            log.debug("send to {} failed: {}", c.who.id(), ex.toString());
            try { c.raw.close(); } catch (Exception ignored) { }
        }
    }
}
