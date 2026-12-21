package com.advisor.platform.api;

import com.advisor.platform.core.Principal;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.time.Clock;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** What one advisor knows about one client: people in their life, what they said, a private note. Never visible to other advisors. */
@RestController
@RequestMapping("/me/clients")
public class ClientFileController {
    private final JdbcClient jdbc;
    private final Clock clock;

    public ClientFileController(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    private String clientId(String name) {
        return jdbc.sql("SELECT id FROM client WHERE name_key = ? ORDER BY created_at LIMIT 1").param(name.trim().toLowerCase()).query(String.class).optional().orElse(null);
    }

    private static String cut(Object v, int max) {
        String t = v == null ? "" : String.valueOf(v).trim();
        return t.isEmpty() ? null : t.substring(0, Math.min(max, t.length()));
    }

    @GetMapping("/{name}/file")
    public Map<String, Object> get(HttpServletRequest req, @PathVariable String name) {
        Principal me = (Principal) req.getAttribute("principal");
        Map<String, Object> out = new LinkedHashMap<>();
        String cid = clientId(name);
        out.put("note", cid == null ? "" : jdbc.sql("SELECT note FROM client_file WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).query(String.class).optional().orElse(""));
        Map<String, Object> birth = new LinkedHashMap<>();
        var b = cid == null ? null : jdbc.sql("SELECT birth_date, birth_time, birth_place FROM client_file WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid)
                .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2), rs.getString(3)}).optional().orElse(null);
        birth.put("date", b == null || b[0] == null ? "" : b[0]);
        birth.put("time", b == null || b[1] == null ? "" : b[1]);
        birth.put("place", b == null || b[2] == null ? "" : b[2]);
        out.put("birth", birth);
        out.put("facts", cid == null ? List.of() : jdbc.sql("SELECT body FROM client_fact WHERE advisor_id = ? AND client_id = ? ORDER BY pos").params(me.id(), cid).query(String.class).list());
        out.put("rel", cid == null ? List.of() : jdbc.sql("SELECT name, relation, age FROM client_person WHERE advisor_id = ? AND client_id = ? ORDER BY pos").params(me.id(), cid)
                .query((rs, n) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("name", rs.getString(1)); m.put("rel", rs.getString(2));
                    int age = rs.getInt(3);
                    if (!rs.wasNull()) m.put("age", age);
                    return m;
                }).list());
        return out;
    }

    @SuppressWarnings("unchecked")
    @Transactional
    @PutMapping("/{name}/file")
    public ResponseEntity<Map<String, Object>> put(HttpServletRequest req, @PathVariable String name, @RequestBody Map<String, Object> body) {
        Principal me = (Principal) req.getAttribute("principal");
        String cid = clientId(name);
        if (cid == null) return ResponseEntity.status(404).body(Map.of("error", "unknown client"));
        String note = String.valueOf(body.getOrDefault("note", ""));
        List<Object> facts = (List<Object>) body.getOrDefault("facts", new ArrayList<>());
        List<Map<String, Object>> rel = (List<Map<String, Object>>) body.getOrDefault("rel", new ArrayList<>());
        if (note.length() > 4000 || facts.size() > 100 || rel.size() > 50) return ResponseEntity.status(413).body(Map.of("error", "too much"));
        jdbc.sql("DELETE FROM client_file WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).update();
        Map<String, Object> birth = (Map<String, Object>) body.getOrDefault("birth", Map.of());
        String bd = cut(birth.get("date"), 10), bt = cut(birth.get("time"), 5), bp = cut(birth.get("place"), 80);
        jdbc.sql("INSERT INTO client_file (advisor_id, client_id, note, updated_at, birth_date, birth_time, birth_place) VALUES (?,?,?,?,?,?,?)")
                .params(me.id(), cid, note, Timestamp.from(clock.instant()), bd, bt, bp).update();
        jdbc.sql("DELETE FROM client_fact WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).update();
        int i = 0;
        for (Object f : facts) jdbc.sql("INSERT INTO client_fact (advisor_id, client_id, pos, body) VALUES (?,?,?,?)").params(me.id(), cid, i++, String.valueOf(f).substring(0, Math.min(400, String.valueOf(f).length()))).update();
        jdbc.sql("DELETE FROM client_person WHERE advisor_id = ? AND client_id = ?").params(me.id(), cid).update();
        i = 0;
        for (Map<String, Object> r : rel) {
            Object age = r.get("age");
            jdbc.sql("INSERT INTO client_person (advisor_id, client_id, pos, name, relation, age) VALUES (?,?,?,?,?,?)")
                    .params(me.id(), cid, i++, String.valueOf(r.get("name")), String.valueOf(r.getOrDefault("rel", "")), age == null ? null : ((Number) age).intValue()).update();
        }
        return ResponseEntity.ok(Map.of("ok", true));
    }
}
