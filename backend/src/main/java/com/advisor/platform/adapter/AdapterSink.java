package com.advisor.platform.adapter;

import java.time.Instant;

/** What an adapter reports to the core. The core never reaches into an adapter's internals. */
public interface AdapterSink {
    void offer(String externalSessionId, String clientName, String hint);
    void clientMessage(String externalSessionId, String text, Instant clientTs);
    void clientTyping(String externalSessionId, boolean typing);
    void clientEnded(String externalSessionId);
    void clientBoughtTime(String externalSessionId, long extraMs);
    void channelState(AdapterHealth state);
}
