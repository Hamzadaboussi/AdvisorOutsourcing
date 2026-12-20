package com.advisor.platform.adapter;

import java.time.Instant;
import java.util.List;

/** What an adapter reports to the core. The core never reaches into an adapter's internals. */
public interface AdapterSink {
    void offer(String externalSessionId, String clientName, String hint);
    void clientMessage(String externalSessionId, String text, Instant clientTs);
    void clientTyping(String externalSessionId, boolean typing);
    void clientEnded(String externalSessionId);
    void clientBoughtTime(String externalSessionId, long extraMs);
    void channelState(AdapterHealth state);

    /** A client message with its position in the marketplace's own thread (1, 2, 3...): it can never be stored twice. */
    default void clientMessage(String externalSessionId, String text, Instant clientTs, int ordinal) { clientMessage(externalSessionId, text, clientTs); }
    /** The marketplace shows the chat as open: the accept really worked. */
    default void siteStarted(String externalSessionId) {}
    /** The marketplace shows the chat as closed, whoever closed it. */
    default void siteClosed(String externalSessionId) {}
    /** The full thread of one chat as the marketplace shows it now. */
    default void thread(String externalSessionId, String state, List<ThreadMsg> messages) {}
    /** Everything the marketplace shows right now: open requests and chats. */
    default void snapshot(List<SiteRequest> requests, List<SiteChat> chats) {}

    record ThreadMsg(String from, String text) {}
    record SiteRequest(String ext, String name, String hint) {}
    record SiteChat(String ext, String state) {}
}
