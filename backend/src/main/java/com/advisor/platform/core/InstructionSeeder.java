package com.advisor.platform.core;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Puts the shipped AI instructions in the database so the admin can edit them from there on.
 * A kind whose shipped text was rewritten (REWRITTEN) gets a new version in databases that already hold an older one,
 * and an advisor's saved copy of that kind is dropped so the old rules cannot come back through their own settings.
 */
@Component
public class InstructionSeeder {
    private static final Logger log = LoggerFactory.getLogger(InstructionSeeder.class);
    private static final String[] KINDS = {"style", "persona", "skills", "studio", "coach", "seer", "modes", "client", "temper_easy", "temper_skeptical", "temper_hard", "ping"};
    /** Kinds whose shipped text changed on purpose (the human-leads redesign: no hooks, no confident predictions). */
    static final List<String> REWRITTEN = List.of("style", "persona", "skills", "studio", "coach", "seer", "modes");
    private final JdbcClient jdbc;
    private final Clock clock;
    private final ObjectMapper json = new ObjectMapper();

    public InstructionSeeder(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void seed() throws Exception {
        for (String kind : KINDS) {
            String text = new String(new ClassPathResource("ai/" + kind + ".md").getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            int n = jdbc.sql("SELECT COUNT(*) FROM ai_instruction WHERE kind = ?").param(kind).query(Integer.class).single();
            if (n == 0) {
                insert(kind, 1, text);
                continue;
            }
            if (!REWRITTEN.contains(kind)) continue;
            int same = jdbc.sql("SELECT COUNT(*) FROM ai_instruction WHERE kind = ? AND content = ?").params(kind, text).query(Integer.class).single();
            if (same > 0) continue; // this text was already put in: later edits by the admin stay
            int next = jdbc.sql("SELECT MAX(version) + 1 FROM ai_instruction WHERE kind = ?").param(kind).query(Integer.class).single();
            insert(kind, next, text);
            dropSavedCopies(kind);
            log.info("AI instruction '{}' replaced by the new shipped text as version {}", kind, next);
        }
    }

    private void insert(String kind, int version, String text) {
        jdbc.sql("INSERT INTO ai_instruction (kind, version, content, created_at) VALUES (?,?,?,?)")
                .params(kind, version, text, Timestamp.from(clock.instant())).update();
    }

    /** An advisor's saved prompts win over the shipped ones, so a saved copy of a rewritten kind is removed. */
    private void dropSavedCopies(String kind) throws Exception {
        for (var row : jdbc.sql("SELECT advisor_id, body FROM advisor_pref").query((rs, i) -> new String[] {rs.getString(1), rs.getString(2)}).list()) {
            JsonNode root = json.readTree(row[1]);
            if (root.path("prompts").has(kind) && root instanceof ObjectNode o) {
                ((ObjectNode) o.get("prompts")).remove(kind);
                jdbc.sql("UPDATE advisor_pref SET body = ? WHERE advisor_id = ?").params(json.writeValueAsString(o), row[0]).update();
            }
        }
    }
}
