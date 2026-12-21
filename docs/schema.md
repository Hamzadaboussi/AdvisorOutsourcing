# Database schema

One baseline migration: `backend/src/main/resources/db/migration/V1__schema.sql`. It runs on PostgreSQL 16 (hosted) and on H2 in PostgreSQL mode (local runs and tests). Both are tested against the same suite.

Conventions: ids are short text keys the platform makes; every instant is `TIMESTAMP WITH TIME ZONE`; every relation has a foreign key; every closed set of values has a `CHECK`.

```mermaid
erDiagram
  account ||--o{ client : has
  account ||--o{ session : receives
  client  ||--o{ session : "talks in"
  advisor ||--o{ session : "answers"
  session ||--o{ message : contains
  session ||--o{ note : "ends with"
  advisor ||--o{ client_file : keeps
  client  ||--o{ client_file : "is described by"
  client_file ||--o{ client_fact : lists
  client_file ||--o{ client_person : lists
  session ||--o{ expectation : "is proven by"
  session ||--o{ integrity_issue : "is checked by"
```

| Table | Holds |
|---|---|
| `advisor` | people who sign in (`ADVISOR` or `ADMIN`) and their token |
| `account` | a marketplace account the platform works through |
| `client` | a person on one account. The marketplace gives no stable id, so the lower-cased name is the identity (`name_key`) |
| `session` | one paid chat: offered, active, over, ended or expired, with its clock (`started_at`, `end_at`, `ended_at`) |
| `session_full` | view: a session with its client's name |
| `message` | every message in both directions. `client_msg_id` makes a repeated send harmless, `ext_seq` makes sure a client message is never stored twice |
| `note` | the private note an advisor writes when a session ends |
| `client_file`, `client_fact`, `client_person` | what one advisor knows about one client; never visible to another advisor |
| `event` | the ordered log the sockets replay from after a reconnect |
| `gate`, `ai_instruction` | rules and AI prompts an admin edits (versioned) |
| `expectation`, `integrity_issue` | proof that each action happened, and what the reconciler found |

## Known limits

- A client is identified by name within an account. Two different people with the same name are one client until the marketplace exposes a real id.
- The client-file endpoints look a client up by name across accounts and take the oldest match.
- Message `status` and session `over_reason` are not yet `CHECK`-constrained; the code sets a fixed list, and a constraint can be added once that list stops changing.

## V2 (`V2__market_and_birth.sql`)

- `account.label` of `acc-1` is set to `Nebula`; the label is the marketplace badge shown on every request and chat.
- `client_file.birth_date`, `birth_time`, `birth_place`: optional birth data kept per advisor and client.
- `advisor_pref(advisor_id PK, body, updated_at)`: each advisor's own AI settings as JSON (prompts, speed, coach sections).
- History no longer returns conversations: it lists sessions with date, duration, mood and note only.
