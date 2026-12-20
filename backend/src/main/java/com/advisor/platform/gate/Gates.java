package com.advisor.platform.gate;

import com.fasterxml.jackson.databind.JsonNode;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** The built-in gates. Their order and parameters live in the database, not here. */
public final class Gates {
    private Gates() {}

    @Component
    public static class SessionOpen implements Gate {
        public String id() { return "session_open"; }
        public GateResult check(GateContext ctx, JsonNode params) {
            return "ACTIVE".equals(ctx.sessionState())
                    ? GateResult.ok()
                    : GateResult.block(id(), "The session is closed. Write your note to finish.");
        }
    }

    @Component
    public static class Length implements Gate {
        public String id() { return "length"; }
        public GateResult check(GateContext ctx, JsonNode params) {
            int maxChars = params.path("maxChars").asInt(400);
            int maxLines = params.path("maxLines").asInt(6);
            String t = ctx.text();
            if (t.isBlank()) return GateResult.block(id(), "Empty message.");
            if (t.length() > maxChars) return GateResult.block(id(), "Too long: " + t.length() + " of " + maxChars + " characters.");
            long lines = t.lines().count();
            if (lines > maxLines) return GateResult.block(id(), "Too many lines: " + lines + " of " + maxLines + ".");
            return GateResult.ok();
        }
    }

    @Component
    public static class ContactDetails implements Gate {
        private static final Pattern EMAIL = Pattern.compile("[\\w.+-]+\\s*(@|\\(at\\))\\s*[\\w-]+\\s*(\\.|\\(dot\\))\\s*\\w{2,}", Pattern.CASE_INSENSITIVE);
        private static final Pattern PHONE = Pattern.compile("(?<!\\d)(\\+?\\d[\\d\\s().-]{7,}\\d)(?!\\d)");
        private static final Pattern LINK = Pattern.compile("(https?://|www\\.|\\b[\\w-]+\\.(com|net|org|io|me|tn|fr)\\b)", Pattern.CASE_INSENSITIVE);
        private static final Pattern HANDLE = Pattern.compile("(^|\\s)@\\w{3,}");
        private static final Pattern APPS = Pattern.compile("\\b(whatsapp|telegram|instagram|snapchat|viber|signal|messenger)\\b", Pattern.CASE_INSENSITIVE);

        public String id() { return "contact_details"; }
        public GateResult check(GateContext ctx, JsonNode params) {
            String t = ctx.text();
            if (EMAIL.matcher(t).find()) return GateResult.block(id(), "Looks like an email address. Contact details stay on the platform.");
            if (PHONE.matcher(t).find()) return GateResult.block(id(), "Looks like a phone number. Contact details stay on the platform.");
            if (LINK.matcher(t).find()) return GateResult.block(id(), "Links are not allowed in chat.");
            if (HANDLE.matcher(t).find()) return GateResult.block(id(), "Looks like a social handle.");
            if (APPS.matcher(t).find()) return GateResult.block(id(), "Moving the client to another app is not allowed.");
            return GateResult.ok();
        }
    }

    @Component
    public static class ForbiddenTerms implements Gate {
        public String id() { return "forbidden_terms"; }
        public GateResult check(GateContext ctx, JsonNode params) {
            String lower = ctx.text().toLowerCase();
            for (JsonNode term : params.path("terms")) {
                String x = term.asText("").toLowerCase();
                if (!x.isBlank() && lower.contains(x)) {
                    return GateResult.block(id(), "Not allowed to say: \"" + term.asText() + "\".");
                }
            }
            return GateResult.ok();
        }
    }

    @Component
    public static class Rate implements Gate {
        private final JdbcClient jdbc;
        private final Clock clock;

        public Rate(JdbcClient jdbc, Clock clock) {
            this.jdbc = jdbc;
            this.clock = clock;
        }

        public String id() { return "rate"; }
        public GateResult check(GateContext ctx, JsonNode params) {
            int perMinute = params.path("perMinute").asInt(30);
            Timestamp since = Timestamp.from(clock.instant().minus(Duration.ofMinutes(1)));
            int n = jdbc.sql("SELECT COUNT(*) FROM message WHERE session_id = ? AND direction = 'out' AND ts > ?")
                    .param(ctx.sessionId()).param(since).query(Integer.class).single();
            return n >= perMinute ? GateResult.block(id(), "Slow down: " + perMinute + " messages per minute at most.") : GateResult.ok();
        }
    }
}
