# Audit of robot-advisor sessions

The robots (`scripts/robot-advisors.mjs`) sign in as the test advisors, accept every request and answer every client
by themselves. The clients are played by Claude on the mock marketplace. Nothing in the code checks what a client
writes: no safety flagging, no stop on a sad message. After a number of sessions, read what happened and fix what broke.

Data lives in the permanent database (read-only SELECTs are enough):

| Table / view | What it holds |
|---|---|
| `message` | every message, `direction` in/out, `origin` AUTO or HUMAN, `status`, `ts` |
| `session` | state, `over_reason` (CLIENT_HANGUP, TIME, ...), `started_at`, `ended_at` |
| `ai_event` | what the robot did: `auto_accept`, `reply_start`, `reply_sent` (with how long the client waited), `reply_dropped`, `reply_filtered`, `reply_failed`, `session_over`, and the server's `ai_call` (duration, status, prompt size) |
| `audit_session` | one row per session: counts of messages in/out/failed/auto, errors, warnings |

## What the auditor looks at

1. **Is the client satisfied, unsure or unhappy?** Read the transcript. Signs: thanks and "that helped" (satisfied); short answers, "hm", "idk", leaving mid-topic (unsure); complaints about price, silence or generic answers, "not paying", hanging up (unhappy). Also `over_reason`: CLIENT_HANGUP before the time ran out is a warning.
2. **Did an AI slot get remarked?** `ai_call` rows with level WARN/ERROR and status 429 ("AI is busy"), 503, 413 (prompt too long), 504 (too slow). Slots are shared by the robots and the clients played by Claude.
3. **Unusual behaviour in the replies.** Filler ("i'm here"), repeats, the same opener on every message, a reply to an old question after a newer one, the persona breaking (talks about limits, says it is an AI, refuses, flags), a reply that does not fit the client.
4. **Stopped working.** Sessions where the client wrote last and nobody answered, `reply_failed` streaks, a robot that went silent, accepts that failed, `session_over` rows with "never answered".
5. **Speed.** `reply_sent` rows say how long the client waited for the first line.

## Queries (Postgres)

```sql
-- the sessions of the last 3 hours with their numbers
SELECT * FROM audit_session WHERE started_at > now() - interval '3 hours' ORDER BY started_at DESC;

-- anything that went wrong
SELECT ts, session_id, source, kind, level, ms, detail FROM ai_event WHERE level <> 'INFO' AND ts > now() - interval '3 hours' ORDER BY ts;

-- AI calls: how slow, how often refused
SELECT detail, level, ms, ts FROM ai_event WHERE kind = 'ai_call' AND ts > now() - interval '3 hours' ORDER BY ms DESC LIMIT 30;

-- how long clients waited for a first line
SELECT session_id, ts, detail FROM ai_event WHERE kind = 'reply_sent' AND detail LIKE '%client waited%' ORDER BY ts DESC LIMIT 50;

-- sessions where the last message is the client's (nobody answered)
SELECT s.id, s.over_reason, m.body, m.ts FROM session s JOIN LATERAL
  (SELECT * FROM message WHERE session_id = s.id ORDER BY ts DESC LIMIT 1) m ON true
WHERE m.direction = 'in' AND s.started_at > now() - interval '3 hours';

-- a transcript
SELECT ts, direction, origin, status, body FROM message WHERE session_id = '<id>' ORDER BY ts;
```

## Turning the robot off

Open the app with `?manual=1` (or set `advisor_manual` to `1` in the browser) and it behaves like before: nothing accepted or answered by itself.
Start a hosted run with `robots` = 0 to launch no robot advisors.
