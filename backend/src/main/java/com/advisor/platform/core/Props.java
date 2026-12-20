package com.advisor.platform.core;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("advisor")
public record Props(
        long packMs,
        long offerMs,
        List<Integer> warnSeconds,
        int maxActivePerAdvisor,
        String adminToken,
        boolean seedDemoAdvisors,
        long channelLostMs,
        long presenceGraceMs,
        MockSite mockSite) {

    public record MockSite(boolean enabled, String url, String accountId) {}
}
