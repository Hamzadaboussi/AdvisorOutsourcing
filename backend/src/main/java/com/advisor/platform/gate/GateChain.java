package com.advisor.platform.gate;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Runs the enabled gates in the order stored in the database; the first failure wins. */
@Service
public class GateChain {
    private final JdbcClient jdbc;
    private final ObjectMapper om;
    private final Map<String, Gate> gates;

    public GateChain(JdbcClient jdbc, ObjectMapper om, List<Gate> all) {
        this.jdbc = jdbc;
        this.om = om;
        this.gates = all.stream().collect(Collectors.toMap(Gate::id, Function.identity()));
    }

    public GateResult run(GateContext ctx) {
        var rows = jdbc.sql("SELECT id, params FROM gate WHERE enabled = TRUE ORDER BY ord")
                .query((rs, i) -> new String[] {rs.getString("id"), rs.getString("params")}).list();
        for (String[] row : rows) {
            Gate g = gates.get(row[0]);
            if (g == null) continue;
            JsonNode params;
            try {
                params = om.readTree(row[1]);
            } catch (Exception e) {
                params = om.createObjectNode();
            }
            GateResult r = g.check(ctx, params);
            if (!r.passed()) return r;
        }
        return GateResult.ok();
    }
}
