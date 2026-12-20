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
    void sendMessage(String externalSessionId, String text);
    void setTyping(String externalSessionId, boolean typing);
    void hangUp(String externalSessionId);
    AdapterHealth health();
}
