package com.advisor.platform.adapter;

/**
 * One implementation per source of clients: the mock site now, real marketplaces later,
 * and the platform's own client site after that. Adapters report events through the sink
 * and execute commands the core sends back. They never talk to advisors.
 */
public interface ChannelAdapter {
    String channel();
    String accountId();
    void start(AdapterSink sink);
    void stop();
    void accept(String externalSessionId);
    /**
     * Must return only once the channel has confirmed it took the message, and must throw otherwise.
     * `messageId` is an idempotency key: sending the same id twice must not reach the client twice.
     */
    void sendMessage(String externalSessionId, String messageId, String text);
    void setTyping(String externalSessionId, boolean typing);
    void hangUp(String externalSessionId);
    /** Tell the channel whether the advisors are available (ONLINE, BUSY, PAUSED or OFFLINE); only ONLINE should receive new requests. */
    default void setAvailability(String state) {}
    /** How many frames of each kind arrived from the channel since the start, for the audit heartbeat. */
    default java.util.Map<String, Long> frameCounts() { return java.util.Map.of(); }
    AdapterHealth health();
    /** Ask the channel to report what it shows now: one chat's thread, or (null) everything. Answers arrive through the sink. */
    default void requestSync(String externalSessionId) {}
}
