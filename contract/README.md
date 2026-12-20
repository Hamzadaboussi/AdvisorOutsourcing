# Contract

The single source of truth for how the advisor app, the admin console, the backend and the channel adapters talk to each other. Every other module is written against this file.

## Roles

| Role | Can do |
|------|--------|
| `ADMIN` | Owns marketplace accounts, advisors, rules, AI instructions and gates. Can watch and take over any session. |
| `ADVISOR` | Sets presence, claims requests, writes in the sessions he claimed, writes notes. Nothing else. |

Both connect with a bearer token. Tokens are issued by the admin.

## Session states

```
OFFERED  --claim-->  ACTIVE  --pack timer 0:00-->  OVER  --note saved-->  ENDED
   |                    |                            |
   +--offer expired     +--client hang-up------------+--> (OVER, reason=CLIENT_HANGUP)
   +--claimed elsewhere
```

- `OFFERED`: a request is visible to eligible advisors for 45 s. The first valid claim wins (atomic). Everyone else gets `request_taken`.
- `ACTIVE`: the advisor may send messages. The pack timer (default 5 min, `packMs`) runs on the server.
- `OVER`: time is up or the client hung up. No more outgoing messages. The advisor can only write the closing note.
- `ENDED`: note saved. Terminal.

Extra time bought by the client (`pack_extended`) moves `OVER` back to `ACTIVE` only if the note is not yet saved.

## Transport

- WebSocket: `GET /ws?token=<token>&since=<seq>`
- REST (admin): `/api/**`, same bearer token.
- All WebSocket frames are JSON text. One frame, one object.

### Replay

Every event has a global, strictly increasing `seq`. On connect the server first sends `hello`, then every event with `seq > since` that the caller may see, then goes live. The client stores the last `seq` it applied and passes it back on reconnect. Applying an event twice must be harmless (clients ignore `seq <= last`).

## Server to client (events)

Envelope: `{ "seq": 412, "ts": "2026-12-20T14:03:11.120Z", "type": "...", ...payload }`

| type | payload | audience |
|------|---------|----------|
| `hello` | `advisorId, role, serverTime, lastSeq` | caller (not logged, no seq) |
| `presence` | `advisorId, state` (`OFFLINE`, `ONLINE`, `PAUSED`, `BUSY`) | admin, caller |
| `request_offered` | `sessionId, clientName, clientHint, offerExpiresAt` | eligible advisors |
| `request_taken` | `sessionId, byAdvisorId` | everyone who saw the offer |
| `request_expired` | `sessionId` | everyone who saw the offer |
| `session_started` | `sessionId, advisorId, startedAt, endAt, packMs` | owner, admin |
| `message_in` | `sessionId, messageId, text, clientTs` | owner, admin |
| `message_out` | `sessionId, messageId, text, status` (`QUEUED`, `SENT`, `FAILED`) | owner, admin |
| `client_typing` | `sessionId, typing` | owner |
| `session_warning` | `sessionId, secondsLeft` (60, 30) | owner |
| `session_over` | `sessionId, reason` (`TIME`, `CLIENT_HANGUP`, `CHANNEL_LOST`) | owner, admin |
| `pack_extended` | `sessionId, endAt` | owner, admin |
| `session_ended` | `sessionId, noteId` | owner, admin |
| `gate_result` | `sessionId, commandId, passed, gate, reason` | owner |
| `channel_state` | `accountId, state` (`LIVE`, `RECOVERING`, `DOWN`), `since` | everyone |
| `config_changed` | `kind` (`ai_instructions`, `rules`), `version` | everyone |

`channel_state` is the availability signal: while not `LIVE`, `message_out` is held as `QUEUED` and flushed in order on recovery.

## Client to server (commands)

Envelope: `{ "id": "c-91", "cmd": "...", ... }`. The server answers each with an ack: `{ "ack": "c-91", "ok": true }` or `{ "ack": "c-91", "ok": false, "error": "CODE", "message": "..." }`.

| cmd | payload | errors |
|-----|---------|--------|
| `set_presence` | `state` (`ONLINE`, `PAUSED`, `OFFLINE`) | `HAS_LIVE_SESSIONS` when going offline |
| `claim` | `sessionId` | `TAKEN`, `EXPIRED`, `NOT_ONLINE`, `AT_CAPACITY` |
| `send_message` | `sessionId, text, clientMsgId` | `NOT_OWNER`, `SESSION_CLOSED`, `GATE_BLOCKED`, `DUPLICATE` |
| `typing` | `sessionId, typing` | `NOT_OWNER` |
| `hang_up` | `sessionId` | `NOT_OWNER` |
| `save_note` | `sessionId, text, mood` | `NOT_OWNER`, `NOT_OVER` |
| `ping` | none | none (heartbeat, expected every 15 s) |

`clientMsgId` makes sends idempotent: the same id twice gives `DUPLICATE` with the original `messageId`, never a second message to the client.

Capacity: an advisor holds at most 2 `ACTIVE` sessions. Presence becomes `BUSY` at 2 and he receives no new offers.

## Outgoing gates

Every `send_message` runs the gate chain on the server, in order, before it reaches the adapter. The first failing gate blocks the message and returns `GATE_BLOCKED` plus a `gate_result` event.

1. `session_open`: the session is `ACTIVE`.
2. `length`: max characters per message (default 400) and max lines (default 6).
3. `contact_details`: no phone numbers, emails, handles or off-platform links.
4. `forbidden_terms`: the admin's list (for example: medical or legal claims).
5. `rate`: max messages per minute per session.

Gates are data, not code branches: each is `{ id, enabled, params }` stored in the database and edited from the admin console. The AI output is never trusted: a studio or coach draft goes through the same chain when the advisor sends it.

## Channel adapter interface

The core knows nothing about marketplaces. An adapter implements:

```
interface ChannelAdapter {
  String channel();                              // "mock-nebula", later "nebula", "astrotalk", "direct"
  void start(AdapterSink sink);
  void sendMessage(String externalSessionId, String text);
  void setTyping(String externalSessionId, boolean typing);
  void hangUp(String externalSessionId);
  AdapterHealth health();                        // LIVE | RECOVERING | DOWN
}

interface AdapterSink {
  void offer(String externalSessionId, String clientName, String hint);
  void clientMessage(String externalSessionId, String text, Instant clientTs);
  void clientTyping(String externalSessionId, boolean typing);
  void clientEnded(String externalSessionId);
  void clientBoughtTime(String externalSessionId, long extraMs);
  void channelState(AdapterHealth state);
}
```

Adapters report; the core decides. An adapter never talks to advisors directly.

## Admin REST resources

| Resource | Purpose |
|----------|---------|
| `GET/POST /api/accounts` | marketplace accounts (channel, label, credentials reference) |
| `GET/POST /api/advisors`, `POST /api/advisors/{id}/token` | advisors and their tokens |
| `GET/PUT /api/gates` | the gate chain and its params |
| `GET/PUT /api/ai-instructions` | versioned prompts for coach, studio, client simulator, pings |
| `GET /api/sessions`, `GET /api/sessions/{id}` | history and transcript |
| `POST /api/sessions/{id}/takeover` | admin takes a session from an advisor |
| `GET /api/metrics` | response time, conversion, minutes worked, channel uptime |

## Latency budget (what the tests assert)

| Path | Target (p95) |
|------|--------------|
| client message on the channel to `message_in` on the advisor | under 500 ms |
| `send_message` to the message on the channel (gates included) | under 400 ms |
| offer shown to claim acknowledged | under 150 ms |
| reconnect to fully replayed | under 2 s for 1,000 missed events |

## Amendments (kept in step with the code)

- Acks carry a `data` field (e.g. the stored message for `send_message`).
- `takeover` exists as a command and as admin REST.
- `ChannelAdapter.sendMessage(ext, messageId, text)` must confirm delivery or throw; `messageId` is the idempotency key, so a retry cannot reach the client twice.
- Close reason `ADVISOR_HANGUP` was added (TIME, CLIENT_HANGUP, ADVISOR_HANGUP, CHANNEL_LOST).
- WebSocket `since=-1` means live only, no replay.
- `GET /me/state` returns the snapshot (read `lastSeq` first, then open the socket with `since=lastSeq`). `GET /me/ai-instructions` returns the latest version per kind.
- Messages can be `FAILED` with a `reason` when the site refuses them (non-retryable).
- Delivery is at-least-once on the wire and exactly-once in effect, through `clientMsgId` on the way in and `messageId` on the way to the site.
