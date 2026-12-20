# AdvisorOutsourcing

A platform for advisors who work chat sessions on marketplace accounts that the admin owns. The advisor sees one workspace; the backend holds the sessions, the clock, the rules and the connection to the marketplace.

```
 marketplace (or mock)  <-- adapter -->  backend  <-- one WebSocket -->  advisor app
                                            ^
                                      admin console / REST
```

## Modules

| Folder | What it is | Status |
|--------|------------|--------|
| `contract/` | Events, commands, session states, gates, adapter interface, latency targets | written |
| `backend/` | Spring Boot 3 (Java 21). Sessions, atomic claim, server pack timer, gate chain, event log with replay, presence, admin REST | working, 10 tests |
| `mock-nebula/` | A fake chat marketplace with scripted clients and a panel to break things (drop, outage, silence, delay) | working, 4 tests |
| `advisor-app/` | React app for the advisor. Talks only to the backend | in progress |
| `admin/` | Admin console | not started (REST exists) |
| `tests/` | End-to-end scenarios against the real backend and the mock site, with a report | working, 14 checks |

## Run it

```bash
# 1. the fake marketplace (http://localhost:4000)
cd mock-nebula && npm install && npm start

# 2. the backend (http://localhost:8080, WebSocket at /ws)
cd backend && mvn package -DskipTests && java -jar target/platform-backend-0.1.0-SNAPSHOT.jar
```

Demo tokens: advisors `tok-amira`, `tok-karim`, `tok-sana`; admin `dev-admin-token` (set `ADMIN_TOKEN` in real use).
Without `DB_URL` the backend uses an in-memory H2; for Postgres set `DB_URL`, `DB_USER`, `DB_PASSWORD`.

## Tests

```bash
cd backend && mvn test              # core behavior
cd mock-nebula && npm test          # the simulator
cd tests && npm install && npm run e2e   # real backend + mock site, writes tests/REPORT.md
```

## Design rules worth keeping

- **The server owns the clock.** The 5-minute pack is timed on the backend and survives a restart.
- **Gates run on the server**, in the send path, and never trust an advisor client or an AI draft.
- **At-least-once to the channel, exactly-once in effect.** Every outgoing message carries its id; the channel confirms it or the message stays queued.
- **A channel is only LIVE after the site answers**, not when a socket opens.
- **Adapters report, the core decides.** Swap the mock for a real adapter without touching anything else.
