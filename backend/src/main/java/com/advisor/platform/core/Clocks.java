package com.advisor.platform.core;

import java.time.Clock;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class Clocks {
    @Bean
    public Clock clock() {
        return Clock.systemUTC();
    }

    @Bean(destroyMethod = "shutdownNow")
    public ScheduledThreadPoolExecutor scheduler() {
        ScheduledThreadPoolExecutor ex = new ScheduledThreadPoolExecutor(4, r -> {
            Thread t = new Thread(r, "platform-timer");
            t.setDaemon(true);
            return t;
        });
        ex.setRemoveOnCancelPolicy(true);
        return ex;
    }
}
