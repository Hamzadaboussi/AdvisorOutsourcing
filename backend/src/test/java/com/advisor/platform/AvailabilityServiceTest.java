package com.advisor.platform;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class AvailabilityServiceTest {
    private static String combine(String... s) {
        try {
            var m = Class.forName("com.advisor.platform.core.AvailabilityService").getDeclaredMethod("combine", java.util.Collection.class);
            m.setAccessible(true);
            return (String) m.invoke(null, List.of(s));
        } catch (Exception e) { throw new RuntimeException(e); }
    }

    @Test
    void theMarketplaceFollowsTheBestAdvisorStatus() {
        assertThat(combine()).isEqualTo("OFFLINE");
        assertThat(combine("OFFLINE", "OFFLINE")).isEqualTo("OFFLINE");
        assertThat(combine("PAUSED", "OFFLINE")).isEqualTo("PAUSED");
        assertThat(combine("BUSY", "PAUSED")).isEqualTo("BUSY");
        assertThat(combine("BUSY", "ONLINE", "OFFLINE")).isEqualTo("ONLINE");
    }
}
