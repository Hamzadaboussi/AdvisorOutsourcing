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


## Testing through a real page (not just a socket)

```
advisor app  ->  backend  ->  browser driver  ->  Nebula reader page  ->  mock Nebula
 (phone/PC)     (Spring)      (Playwright)        (/nebula, plain HTML)    (simulated clients)
```

The mock Nebula is now a normal web page (`mock-nebula/public/nebula.html`): requests with an Accept button, chat
tabs, a send box, an End button. `browser-driver/` opens that page in a browser, reads what it shows and clicks
and types in it, and speaks the platform's adapter protocol to the backend. Nothing in the backend changed.
The page is the only source of truth: a send counts as delivered when it shows up in the page's thread.

- `cd browser-driver && npm test`  5 tests against the page
- `cd tests && VIA_PAGE=1 npm run e2e`  the full 14-check run through the page (report in `tests/REPORT-via-page.md`)
- Headless is for hosted tests only. A real marketplace adapter must run as a normal, visible desktop browser session.

### Run it all (one command) and open it from a phone

```
bash scripts/build-all.sh     # once
bash scripts/start-all.sh     # app + backend :8080, mock panel + reader page :4000
```

- Advisor app: `http://<host>:8080` (sign in as `tok-amira`, `tok-karim` or `tok-sana`)
- Mock Nebula panel: `http://<host>:4000` (spawn clients, outage, mute, latency)

**GitHub Codespaces (no PC needed):** Code > Codespaces > Create on `dev`. `.devcontainer` builds and starts everything.
Open the Ports tab, open port 8080 for the app and 4000 for the panel on the phone. Stop the codespace when done.

## Run it on your PC

**Docker (simplest):** install Docker Desktop, then in the repo folder:

    docker compose up --build

Open http://localhost:8080 (sign in `tok-amira`, `tok-karim` or `tok-sana`) and http://localhost:4000 (mock Nebula panel: spawn clients, break things). Stop with Ctrl+C. First build takes a few minutes.

**Without Docker** (needs Java 21, Node 22, Chrome): `bash scripts/build-all.sh && bash scripts/start-all.sh`, stop with `bash scripts/stop-all.sh`. Set `CHROME_PATH` if Chrome isn't found, `HEADLESS=false` to watch the driver click.

**Checks:** `cd tests && node e2e.mjs` (add `VIA_PAGE=1` to go through the browser page). Admin REST uses `dev-admin-token`.

## Integrity and assertions

Every action has an expected outcome and a deadline (table `expectation`): OFFER_SEEN, ACCEPT_APPLIED, HANGUP_APPLIED, MSG_SEEN, SEND_CONFIRMED. Statuses: PENDING, CONFIRMED, FAILED, WARN, LOST, LATE, DEFERRED. Failures emit admin events `assertion_failed` / `assertion_warning`.
A reconciler compares stored history with the marketplace page (`sync` -> `thread` / `snapshot` frames; client messages carry an ordinal `n`) and repairs gaps (recovered messages, `integrity_issue` table). Advisor screens confirm with `{cmd:'ack', kind:'offer'|'message', ref}`.
Admin REST: `GET /api/assertions`, `GET /api/integrity`, `POST /api/reconcile`. New session end reason `ACCEPT_FAILED`; message statuses `LOST`, source `RECOVERED`.

## Clients played by an AI (MCP)

The mock can run clients that say only what a director tells them (no scripted replies). A director is any script or an AI over MCP.

- JSON API on the mock: `POST /api/clients {name,message,then?}`, `GET /api/clients`, `GET /api/clients/:ext`, `GET /api/clients/:ext/wait?after=N&timeoutMs=` (blocks until the advisor writes), `POST /api/clients/:ext/say {lines}`, `POST /api/clients/:ext/hangup`.
- MCP server: `mock-nebula/mcp/server.js` (tools: new_client, list_clients, read_chat, wait_for_advisor, say, hang_up).

Claude Desktop (stack running on the same PC): add to `claude_desktop_config.json`, restart Claude Desktop:

    { "mcpServers": { "mock-nebula-clients": { "command": "node", "args": ["C:/path/to/AdvisorOutsourcing/mock-nebula/mcp/server.js"], "env": { "MOCK_URL": "http://localhost:4000" } } } }

Run `npm install` in `mock-nebula` first. Then ask: "Create 3 clients with different moods and play them until the chats end. After each advisor message, wait for it, then answer in short lines." Claude acts only while you keep it going, it does not run by itself.

### AI clients with the hosted setup (no PC)

The hosted run also exposes the same tools as a remote MCP server at `<mock link>/mcp/<secret>` (the secret is random per run, printed in `LINKS.md` / the run Summary). In claude.ai: Settings > Connectors > Add custom connector, paste that URL, then ask Claude to play the clients. Anyone with the URL can control the mock clients, so don't share it.

### Hosted setup: one address, AI clients, stable links

`.github/workflows/host-test.yml` serves everything behind one address (`/` app, `/mock/` panel, `/mock/nebula` chat page, `/mcp/<secret>` connector). One-time repo secrets (Settings > Secrets and variables > Actions):

- `NGROK_AUTHTOKEN` and `NGROK_DOMAIN`: a free ngrok account with its free static domain, for a permanent address (otherwise a random trycloudflare address each run).
- `CLAUDE_CODE_OAUTH_TOKEN`: output of `claude setup-token`, so the mock's clients are played by Claude on your subscription with nobody prompting. Without it the clients are scripted.
- `MCP_SECRET`: any long random string, so the connector URL never changes.

Local use of the brain: `BRAIN=claude-cli` (needs the `claude` CLI logged in) or `BRAIN=cmd BRAIN_CMD="your-command"` (reads the prompt on stdin, prints JSON `{"lines":[...],"leave":false}`); `AUTO_SPAWN=1 AUTO_EVERY_MS=90000` keeps creating clients.

## AI support: human leads, AI supports (runs on Claude)

The AI helps the advisor think. It never writes to a client on its own. Design brief: `HANDOFF.md` of the AI redesign canvas.

- **One hint above the reply box** (fast model, shown in about 3 seconds or not at all): what the client is really asking, up to three directions, one thing to avoid. Tapping a direction only sets the note "Your direction: … Write it your way."; it never fills the box. "Not useful" hides it, "Quiet" mutes hints.
- **Help me say it** (the sparkle button): the advisor writes the idea first; with an empty idea no AI call is made. Then three angles, Softer, Shorter or a free instruction. Tapping an angle puts it in the reply box to edit; the advisor presses Send.
- **Care mode** replaces the hint when the client fears a person and something happened, or may harm themselves: questions to ask in the advisor's own words, a "Not now" list, Tell my supervisor, support lines from a fixed official list (the AI never writes a number; the list in `advisor-app/src/ai/support.ts` must be checked by a person before launch), and "This is not a danger sign". The local check is in `advisor-app/src/ai/danger.ts` and tested with the brief's sentences.
- **Memory**: a recap when the chat opens, and an AI-drafted wrap-up with items the advisor can untick. Facts, what the advisor told the client and reminders are stored only after the client agreed to notes (`client_consent`) and can be deleted from the client card. Tables: `advice_given`, `client_reminder`, `suggestion_log` (`V3__ai_support_memory.sql`).
- **Server rules**: `message.origin` is `AUTO` only for automatic replies and the server refuses them (`AUTO_NOT_ALLOWED`) unless the account is on the simulated marketplace; `/me/ai/complete` with `purpose=auto` is refused the same way. A fixed safety preamble in `AiRunner` is added to every prompt and cannot be edited or switched off by the advisor's prompt settings. The shipped prompts are versioned; saved copies of the style, studio and coach prompts are dropped when a new version ships, so the old hook and confident-prediction rules cannot come back.
- Without Claude the hint and the angles simply do not appear; there are no scripted hints.

The app sends prompts to `POST /me/ai/complete`; the backend runs Claude with the command-line tool and the `CLAUDE_CODE_OAUTH_TOKEN` it finds in its environment. The browser never holds a key.
- `GET /me/ai/status` tells whether the AI is connected. Without the token, or when a call fails, the hint and the angles do not appear (no scripted text is shown).
- Settings (all optional): `advisor.ai.model` (default `sonnet`), `advisor.ai.timeout-seconds` (75), `advisor.ai.per-minute` (20 calls per advisor), `advisor.ai.concurrency` (4).
- The prompts (style, coach, studio) are the ones from the prototype and are editable by an admin through `/api/ai-instructions`.
- The client file (people in their life, what they told you, private note) is kept in the advisor's own browser; the platform stores no birth data yet.

## Dashboard and history

`GET /me/stats` (minutes and average first reply for 7 days, requests and accepted today, conversion rate = chats that were extended or got a repeat session with the same client in 30 days) and `GET /me/history` (finished sessions per client: date, duration, mood, note and marketplace; **no conversation is returned**) feed the dashboard and the History list. `GET/PUT /me/prefs` keeps each advisor's own AI settings (prompts and typing speed). `GET/PUT /me/client-file` also carries birth date, time and place. The WS command `alert_supervisor` raises a `supervisor_alert` event for admins. Targets (1,800 min a week, 60 s reply, 257 min a day, 35% conversion) are constants in `advisor-app/src/ui/Dashboard.tsx`.

The platform is called **Psychotherapy**; the advisor app has its own mark and an Adobe-style sign-in (access key, show/hide, keep me signed in, demo accounts). Left out on purpose: old-client pings (need page, driver and adapter work) and the simulated duel, which lives in the mock panel on :4000.

## Storage

Schema and conventions: [docs/schema.md](docs/schema.md). Local runs use an in-memory database. For a permanent one set `DB_URL`, `DB_USER`, `DB_PASSWORD` (a `jdbc:postgresql://...` URL). In the hosted run add the repository secret `DATABASE_URL` with the `postgresql://user:password@host/dbname?sslmode=require` string from your database host; the workflow converts it. Without it, data is lost when the run ends.

## Clients: one at a time, human pace, mixed moods
- **One session per client.** A request from a client who is already waiting or chatting (same name, same marketplace account) is ignored by the platform, and the mock never creates one.
- **Random moods.** When an AI plays the clients, every new client is drawn at random (name, reason, mood: easy, skeptical, hard, emotional, chatty, beginner). Over MCP, call `suggest_client` before `new_client`.
- **Human pace.** Clients read before they answer and type about 28 words a minute (`CLIENT_WPM` changes it), with pauses between lines.


## Status sync and automatic reply

- **Marketplace status follows the advisors.** `AvailabilityService` combines the advisors' status (any online = Online, else Busy, else Paused, else Offline) and tells every channel adapter with `setAvailability`. The mock Nebula page shows it as the reader status (Online, Busy, Paused, Offline); in browser-driver mode the driver clicks those buttons like an advisor. Only an Online reader receives new requests. Chats that are already running continue.
- **Auto reply (per chat, in the advisor app).** On the simulated marketplace only (never on a real account, enforced on the server), a switch in the chat header lets the AI answer the simulated client as the advisor, typed at the advisor's own speed. It waits until the client stops writing, never while the advisor types. Each answer has a different shape, as a person's would: often one short line, sometimes two to four, sometimes one short paragraph (about 30 to 60 words), chosen from how much the client wrote and from the advisor's direction ("short", "explain"). Lines are typed at the advisor's speed with human pauses between them. Messages the client sends meanwhile are queued, not ignored: before each line it looks at the chat, and if the client wrote more it drops the lines it had not sent and writes one answer that covers everything unread (and, when part was already sent, carries on without repeating). If the client is typing it waits a few seconds before sending. Auto replies use a fast model (`advisor.ai.fast-model`, default `haiku`) so answers come in seconds. The advisor guides it live with a free direction or quick chips; a direction applies at once (a reply not yet fully sent is restarted) and stays for later replies until removed. It stops by itself, and says why, when Claude does not answer, when the session ends, or when the client writes something serious (care comes first, with Alert supervisor). It needs Claude: there is no scripted fallback for auto replies.


**Top bar.** One bar across the top of the advisor app holds the Psychotherapy identity, the availability switch (Offline / Online / Pause, the whole bar is coloured by status) and the account menu (AI settings, Sign out).

**Mock clients wait or cut in.** Each time the advisor starts typing, an AI client decides: wait to hear the whole idea (most of the time), or, by mood (hard, chatty and skeptical clients more often), cut in a few seconds later with one short extra line.

**Auto reply safeguards.** The first message is one short greeting by name within about 3 seconds. A client who writes a lot (several messages or a long one) gets one short paragraph, not a stream of lines. A client who keeps writing is still answered: after two re-plans the AI sends what it has and the next answer picks up the newer messages. A reply that refuses, explains itself or talks about the client in the third person is never sent; the AI retries once, then auto reply stops with a note and the advisor takes over.
