package com.advisor.platform.core;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** First start only: puts the default AI instructions in the database so the admin can edit them from there on. */
@Component
public class InstructionSeeder {
    private static final String[] KINDS = {"persona", "skills", "style", "studio", "coach", "client", "temper_easy", "temper_skeptical", "temper_hard", "ping"};
    private final JdbcClient jdbc;
    private final Clock clock;

    public InstructionSeeder(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void seed() throws Exception {
        for (String kind : KINDS) {
            int n = jdbc.sql("SELECT COUNT(*) FROM ai_instruction WHERE kind = ?").param(kind).query(Integer.class).single();
            if (n > 0) continue;
            String text = new String(new ClassPathResource("ai/" + kind + ".md").getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            jdbc.sql("INSERT INTO ai_instruction (kind, version, content, created_at) VALUES (?,?,?,?)")
                    .params(kind, 1, text, Timestamp.from(clock.instant())).update();
        }
    }
}
