package com.advisor.platform;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.advisor.platform.core.AiRunner;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;

class AiRunnerTest {
    private final String fake = Path.of("src/test/resources/fake-claude.sh").toAbsolutePath().toString();

    @Test
    void runsThePromptAndReturnsTheAnswer() {
        AiRunner ai = new AiRunner(true, fake, "sonnet", "haiku", 10, 5, 2);
        assertThat(ai.complete("amira", "hello")).isEqualTo("fake answer from claude");
    }

    @Test
    void isOffWithoutAToken() {
        AiRunner ai = new AiRunner(false, fake, "sonnet", "haiku", 10, 5, 2);
        assertThat(ai.available()).isFalse();
        assertThatThrownBy(() -> ai.complete("amira", "hello")).isInstanceOf(AiRunner.AiException.class).extracting("status").isEqualTo(503);
    }

    @Test
    void limitsHowOftenOneAdvisorCanAsk() {
        AiRunner ai = new AiRunner(true, fake, "sonnet", "haiku", 10, 2, 2);
        ai.complete("karim", "one");
        ai.complete("karim", "two");
        assertThatThrownBy(() -> ai.complete("karim", "three")).extracting("status").isEqualTo(429);
        assertThat(ai.complete("sana", "another advisor is not affected")).isNotBlank();
    }

    @Test
    void refusesEmptyAndHugePrompts() {
        AiRunner ai = new AiRunner(true, fake, "sonnet", "haiku", 10, 5, 2);
        assertThatThrownBy(() -> ai.complete("a", " ")).extracting("status").isEqualTo(400);
        assertThatThrownBy(() -> ai.complete("a", "x".repeat(AiRunner.MAX_PROMPT + 1))).extracting("status").isEqualTo(413);
    }
}
