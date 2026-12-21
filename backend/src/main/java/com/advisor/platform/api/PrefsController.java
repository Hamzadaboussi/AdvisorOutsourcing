package com.advisor.platform.api;

import com.advisor.platform.core.Principal;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** One advisor's own AI instructions, typing speed and coach sections. Other advisors never see them. */
@RestController
@RequestMapping("/me/prefs")
public class PrefsController {
    private final JdbcClient jdbc;
    private final Clock clock;
    private final ObjectMapper json = new ObjectMapper();

    public PrefsController(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @GetMapping
    public ResponseEntity<String> get(HttpServletRequest req) {
        Principal me = (Principal) req.getAttribute("principal");
        String body = jdbc.sql("SELECT body FROM advisor_pref WHERE advisor_id = ?").param(me.id()).query(String.class).optional().orElse("{}");
        return ResponseEntity.ok().header("content-type", "application/json").body(body);
    }

    @PutMapping
    public ResponseEntity<Map<String, Object>> put(HttpServletRequest req, @RequestBody JsonNode body) throws Exception {
        Principal me = (Principal) req.getAttribute("principal");
        String text = json.writeValueAsString(body);
        if (!body.isObject() || text.length() > 60000) return ResponseEntity.status(413).body(Map.of("error", "too large or not an object"));
        jdbc.sql("DELETE FROM advisor_pref WHERE advisor_id = ?").param(me.id()).update();
        jdbc.sql("INSERT INTO advisor_pref (advisor_id, body, updated_at) VALUES (?,?,?)").params(me.id(), text, Timestamp.from(clock.instant())).update();
        return ResponseEntity.ok(Map.of("ok", true));
    }
}
