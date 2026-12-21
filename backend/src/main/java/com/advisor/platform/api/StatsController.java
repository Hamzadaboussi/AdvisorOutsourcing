package com.advisor.platform.api;

import com.advisor.platform.core.Principal;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Real figures for the advisor's dashboard and the history list, computed from the sessions and messages stored. */
@RestController
@RequestMapping("/me")
public class StatsController {
    private final JdbcClient jdbc;
    private final Clock clock;

    public StatsController(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    private static Instant at(Object o) { return o == null ? null : ((Timestamp) o).toInstant(); }

    private record Row(String id, String client, Instant started, Instant ended, Instant endAt, String state) {}

    private List<Row> rows(String advisor, Instant since) {
        return jdbc.sql("SELECT id, client_name, started_at, ended_at, end_at, state FROM session WHERE advisor_id = ? AND started_at IS NOT NULL AND started_at >= ? ORDER BY started_at")
                .params(advisor, Timestamp.from(since)).query((rs, n) -> new Row(rs.getString(1), rs.getString(2), at(rs.getTimestamp(3)),
                        at(rs.getTimestamp(4)), at(rs.getTimestamp(5)), rs.getString(6))).list();
    }

    /** Seconds from the client's first message to the advisor's first answer; null when there was none. */
    private Map<String, Long> firstReplies(List<Row> rows) {
        Map<String, Long> out = new HashMap<>();
        for (Row r : rows) {
            List<Map<String, Object>> ms = jdbc.sql("SELECT direction, ts FROM message WHERE session_id = ? ORDER BY ts").param(r.id()).query().listOfRows();
            Instant firstIn = null;
            for (Map<String, Object> m : ms) {
                Instant t = ((Timestamp) m.get("TS")).toInstant();
                if ("in".equals(m.get("DIRECTION")) && firstIn == null) firstIn = t;
                if ("out".equals(m.get("DIRECTION")) && firstIn != null) { out.put(r.id(), Math.max(0, Duration.between(firstIn, t).getSeconds())); break; }
            }
        }
        return out;
    }

    private static long minutes(Row r, Instant now) {
        Instant end = r.ended() != null ? r.ended() : (r.endAt() != null && r.endAt().isBefore(now) ? r.endAt() : now);
        return Math.max(0, Duration.between(r.started(), end).toSeconds());
    }

    @GetMapping("/stats")
    public Map<String, Object> stats(HttpServletRequest req) {
        Principal me = (Principal) req.getAttribute("principal");
        ZoneId zone = ZoneId.systemDefault();
        Instant now = clock.instant();
        LocalDate today = now.atZone(zone).toLocalDate();
        List<Row> week = rows(me.id(), today.minusDays(6).atStartOfDay(zone).toInstant());
        Map<String, Long> replies = firstReplies(week);

        List<Map<String, Object>> days = new ArrayList<>();
        for (int i = 6; i >= 0; i--) {
            LocalDate d = today.minusDays(i);
            long secs = 0; long rsum = 0; int rn = 0;
            for (Row r : week) {
                if (!r.started().atZone(zone).toLocalDate().equals(d)) continue;
                secs += minutes(r, now);
                if (replies.containsKey(r.id())) { rsum += replies.get(r.id()); rn++; }
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("d", d.getDayOfWeek().getDisplayName(java.time.format.TextStyle.SHORT, java.util.Locale.ENGLISH));
            m.put("min", Math.round(secs / 60.0));
            m.put("replySec", rn == 0 ? null : Math.round((double) rsum / rn));
            days.add(m);
        }
        long weekSecs = week.stream().mapToLong(r -> minutes(r, now)).sum();
        long todayN = week.stream().filter(r -> r.started().atZone(zone).toLocalDate().equals(today)).count();
        List<Long> todayReplies = week.stream().filter(r -> r.started().atZone(zone).toLocalDate().equals(today) && replies.containsKey(r.id())).map(r -> replies.get(r.id())).toList();

        // returning clients: of the clients this advisor chatted with in the last 30 days, how many came back for another session
        List<Row> month = rows(me.id(), today.minusDays(29).atStartOfDay(zone).toInstant());
        Map<String, Integer> perClient = new HashMap<>();
        month.forEach((r) -> perClient.merge(r.client().toLowerCase(), 1, Integer::sum));
        long returning = perClient.values().stream().filter((n) -> n > 1).count();

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("today", Map.of("sessions", todayN, "avgReplySec", todayReplies.isEmpty() ? (Object) "" : Math.round(todayReplies.stream().mapToLong(Long::longValue).average().orElse(0))));
        out.put("days", days);
        out.put("weekMinutes", Math.round(weekSecs / 60.0));
        out.put("weekSessions", week.size());
        out.put("returningPct", perClient.isEmpty() ? null : Math.round(100.0 * returning / perClient.size()));
        return out;
    }

    @GetMapping("/history")
    public List<Map<String, Object>> history(HttpServletRequest req) {
        Principal me = (Principal) req.getAttribute("principal");
        List<Map<String, Object>> rows = jdbc.sql("SELECT s.id, s.client_name, s.started_at, s.ended_at, s.end_at, (SELECT n.body FROM note n WHERE n.session_id = s.id ORDER BY n.ts DESC LIMIT 1) AS note FROM session s WHERE s.advisor_id = ? AND s.state = 'ENDED' ORDER BY s.started_at DESC LIMIT 40")
                .param(me.id()).query().listOfRows();
        Map<String, Map<String, Object>> byClient = new LinkedHashMap<>();
        Set<String> seen = new java.util.HashSet<>();
        for (Map<String, Object> r : rows) {
            String name = (String) r.get("CLIENT_NAME");
            Instant st = at(r.get("STARTED_AT")), en = at(r.get("ENDED_AT"));
            if (en == null) en = at(r.get("END_AT"));
            List<Map<String, Object>> msgs = jdbc.sql("SELECT direction, body, ts FROM message WHERE session_id = ? ORDER BY ts LIMIT 300").param(r.get("ID")).query().listOfRows().stream().map((m) -> {
                Map<String, Object> x = new LinkedHashMap<>();
                x.put("dir", m.get("DIRECTION")); x.put("text", m.get("BODY")); x.put("ts", ((Timestamp) m.get("TS")).toInstant().toString());
                return x;
            }).toList();
            Map<String, Object> sess = new LinkedHashMap<>();
            sess.put("id", r.get("ID"));
            sess.put("startedAt", st == null ? null : st.toString());
            sess.put("durSec", st == null || en == null ? 0 : Math.max(0, Duration.between(st, en).getSeconds()));
            sess.put("note", r.get("NOTE") == null ? "" : r.get("NOTE"));
            sess.put("messages", msgs);
            Map<String, Object> c = byClient.computeIfAbsent(name.toLowerCase(), (k) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("client", name); m.put("sessions", new ArrayList<Map<String, Object>>());
                return m;
            });
            @SuppressWarnings("unchecked") List<Map<String, Object>> l = (List<Map<String, Object>>) c.get("sessions");
            l.add(sess);
        }
        return new ArrayList<>(byClient.values());
    }
}
