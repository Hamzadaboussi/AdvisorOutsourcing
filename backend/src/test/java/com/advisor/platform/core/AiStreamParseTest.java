package com.advisor.platform.core;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class AiStreamParseTest {
    @Test
    void readsTextDeltasAndTheClosingResult() {
        assertEquals("Hel", AiRunner.deltaOf("{\"type\":\"stream_event\",\"event\":{\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Hel\"}}}"));
        assertEquals("", AiRunner.deltaOf("{\"type\":\"system\",\"subtype\":\"init\"}"));
        assertEquals("", AiRunner.deltaOf("not json text_delta"));
        assertEquals("done", AiRunner.resultOf("{\"type\":\"result\",\"result\":\"done\"}"));
        assertEquals("", AiRunner.resultOf("{\"type\":\"assistant\",\"message\":\"result\"}"));
    }
}
