package com.advisor.platform;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;

@TestConfiguration
public class TestConfig {
    @Bean
    public TestAdapter testAdapter() { return new TestAdapter(); }
}
