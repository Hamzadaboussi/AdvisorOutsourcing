package com.advisor.platform;

import com.advisor.platform.adapter.AdapterHealth;
import com.advisor.platform.adapter.AdapterSink;
import com.advisor.platform.adapter.ChannelAdapter;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/** A scripted channel for tests: records what the core sends and lets the test play the client. */
public class TestAdapter implements ChannelAdapter {
    public volatile AdapterSink sink;
    public final List<String> sent = new CopyOnWriteArrayList<>();
    public final List<String> accepted = new CopyOnWriteArrayList<>();
    public final List<String> hungUp = new CopyOnWriteArrayList<>();
    public volatile boolean failSends;
    private volatile AdapterHealth health = AdapterHealth.LIVE;

    public String channel() { return "test"; }
    public String accountId() { return "acc-1"; }
    public void start(AdapterSink sink) { this.sink = sink; sink.channelState(AdapterHealth.LIVE); }
    public void stop() {}
    public void accept(String ext) { accepted.add(ext); }
    public void sendMessage(String ext, String messageId, String text) {
        if (failSends) throw new IllegalStateException("channel down");
        sent.add(ext + ":" + text);
    }
    public void setTyping(String ext, boolean typing) {}
    public void hangUp(String ext) { hungUp.add(ext); }
    public AdapterHealth health() { return health; }

    public void setChannel(AdapterHealth h) {
        health = h;
        sink.channelState(h);
    }
}
