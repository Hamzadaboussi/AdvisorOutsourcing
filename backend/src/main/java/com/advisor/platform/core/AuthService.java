package com.advisor.platform.core;

import java.util.Optional;
import java.util.UUID;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

@Service
public class AuthService {
    private final JdbcClient jdbc;
    private final Props props;

    public AuthService(JdbcClient jdbc, Props props) {
        this.jdbc = jdbc;
        this.props = props;
    }

    public Optional<Principal> resolve(String token) {
        if (token == null || token.isBlank()) return Optional.empty();
        return jdbc.sql("SELECT id, name, role FROM advisor WHERE token = ?").param(token)
                .query((rs, i) -> new Principal(rs.getString(1), rs.getString(2), rs.getString(3))).optional();
    }

    public Principal createAdvisor(String name) {
        String id = "adv-" + UUID.randomUUID().toString().substring(0, 6);
        String token = "tok-" + UUID.randomUUID().toString().replace("-", "");
        jdbc.sql("INSERT INTO advisor (id, name, token, role) VALUES (?,?,?,'ADVISOR')").params(id, name, token).update();
        return new Principal(id, name, "ADVISOR");
    }

    public String tokenOf(String advisorId) {
        return jdbc.sql("SELECT token FROM advisor WHERE id = ?").param(advisorId).query(String.class).optional().orElse(null);
    }

    @EventListener(ApplicationReadyEvent.class)
    public void seed() {
        upsert("admin", "Admin", props.adminToken(), "ADMIN");
        if (props.seedDemoAdvisors()) {
            upsert("adv-amira", "Amira", "tok-amira", "ADVISOR");
            upsert("adv-karim", "Karim", "tok-karim", "ADVISOR");
            upsert("adv-sana", "Sana", "tok-sana", "ADVISOR");
        }
    }

    private void upsert(String id, String name, String token, String role) {
        int n = jdbc.sql("SELECT COUNT(*) FROM advisor WHERE id = ?").param(id).query(Integer.class).single();
        if (n == 0) jdbc.sql("INSERT INTO advisor (id, name, token, role) VALUES (?,?,?,?)").params(id, name, token, role).update();
    }
}
