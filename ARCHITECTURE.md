# Architecture

How Weir is put together, the rules that must keep holding, and where to change things. For commands and conventions see [AGENTS.md](AGENTS.md). For the user-facing view see [the docs](docs/explanation/architecture.mdx).

## Bird's-eye view

Weir is one Cloudflare Worker plus two kinds of SQLite-backed Durable Object. Senders post to signed inbox URLs. The Worker verifies the URL, then hands the request to the Durable Object for that inbox, which stores it and pushes it to every open dashboard and CLI over hibernating WebSockets. The dashboard is a static React app served from the same Worker.

```mermaid
flowchart LR
  subgraph clients [Outside]
    S["Senders<br/>Stripe, GitHub, curl"]
    D["Dashboard<br/>React, in a browser"]
    C["weir CLI<br/>tail, events, forward"]
    T["Replay targets<br/>public URLs"]
    L["Your app<br/>localhost"]
  end

  subgraph cf [Your Cloudflare account, Workers Free plan]
    direction TB
    W["Worker<br/>src/worker/index.ts"]
    A[("Static assets<br/>dist/client")]
    subgraph objects [Durable Objects, SQLite storage]
      I["InboxDurableObject<br/>one per inbox"]
      R["RegistryDurableObject<br/>one, lists inboxes"]
    end
  end

  S -- "ANY /i/:id/*" --> W
  D -- "/api/*, /ws/:id" --> W
  C -- "/api/*, /ws/:id" --> W
  W -- "GET /, assets" --> A
  W -- "fetch: ingest, upgrade" --> I
  W -- "typed RPC: control plane" --> I
  W -- "typed RPC: list inboxes" --> R
  I -- "reportStats, about every 60 s" --> R
  I -- "replay, public https only" --> T
  C -- "forward" --> L
```

Three decisions shape everything else:

1. **Only routes that run the Worker cost quota.** Static assets are free, so the dashboard shell never spends the daily request budget.
2. **One Durable Object per inbox.** It gives ordering, isolation and a natural place for SQLite, rate limits and WebSocket fan-out. Nothing about one inbox can slow another.
3. **The inbox URL is the credential for writing, the admin token for everything else.** Ids are signed with a key derived from the admin token, so a guessed or forged URL is rejected in the Worker before any storage is touched.

## Request lifecycle: ingest

```mermaid
sequenceDiagram
  autonumber
  participant S as Sender
  participant W as Worker
  participant I as InboxDurableObject
  participant Ws as Open dashboards and CLIs
  participant R as RegistryDurableObject

  S->>W: POST /i/{id}.{sig}/path?query
  W->>W: decode path, check ADMIN_TOKEN is set
  W->>W: verify HMAC signature (constant time)
  alt forged, malformed or unsigned id
    W-->>S: 404 not_found (no Durable Object touched)
  else OPTIONS
    W-->>S: 204 with CORS headers (nothing stored)
  else valid
    W->>I: stub.fetch(request)
    I->>I: rate limit, 120 per minute per inbox
    I->>I: read body, cap at 256 KB, flag truncated
    I->>I: insert event row, update counter, trim if over cap plus slack
    I-->>S: configured response, 200 by default, x-weir-event-id header
    I->>Ws: broadcast {type: event} to hibernating sockets
    opt at most once a minute
      I->>R: reportStats (best effort, never fails ingest)
    end
  end
```

Things to notice: the body is **never parsed as JSON** on this path; headers that Cloudflare or proxies add (`cf-*`, `x-forwarded-*`, `x-real-ip`) are dropped before storage; a failure to update the registry is swallowed so ingestion cannot be broken by it.

## Request lifecycle: live feed

```mermaid
sequenceDiagram
  autonumber
  participant B as Dashboard or CLI
  participant W as Worker
  participant I as InboxDurableObject

  B->>W: GET /ws/{id}.{sig} with Upgrade: websocket
  W->>W: verify signature before routing
  W->>I: stub.fetch(upgrade)
  I->>I: accept as hibernating WebSocket, set 5 s auth deadline (alarm)
  I-->>B: 101 Switching Protocols
  B->>I: {type: "auth", token}
  alt token valid within 5 s
    I-->>B: {type: "ready"}
  else wrong token or no auth within 5 s
    I-->>B: close 4401
  else binary frame or malformed message
    I-->>B: close 4400
  end
  loop every 25 s
    B->>I: "ping"
    I-->>B: "pong" (automatic, the object stays asleep)
  end
  I-->>B: {type: "event", event} on every ingest
  I-->>B: {type: "cleared"} when events are cleared
  I-->>B: close 4410 when the inbox is deleted
```

Clients reconnect with backoff (1 s to 30 s). After reconnecting they refetch the newest page and merge by id, because events can arrive while the socket was down. The full protocol is in [`docs/reference/live-feed-protocol.mdx`](docs/reference/live-feed-protocol.mdx).

## Inbox ids and the admin token

```mermaid
flowchart TB
  T["ADMIN_TOKEN<br/>24+ chars, a Worker secret"] -->|"HKDF with purpose label<br/>x-weir:inbox-id:v1"| K["signing key"]
  N["16 random bytes"] -->|base64url, 22 chars| P["id part"]
  P --> M{{"HMAC-SHA-256"}}
  K --> M
  M -->|"truncate, 22 chars"| G["signature part"]
  P --> U["inbox id = id.signature"]
  G --> U
  U --> V["/i/id.signature<br/>/ws/id.signature<br/>/api/inboxes/id.signature"]
```

Consequences: the Worker can validate an id with no storage lookup; changing `ADMIN_TOKEN` invalidates every existing inbox URL; the admin token itself is only ever sent in an `Authorization: Bearer` header or the first WebSocket message, never in a URL.

## Data model

Each Durable Object has its own SQLite database. There is no shared database.

```mermaid
erDiagram
  INBOX_DO_EVENTS {
    text id PK "monotonic in processing order"
    integer arrived_at
    text method
    text path
    text query "stored without the question mark"
    text content_type
    text headers "JSON, lowercase names"
    text body "text or base64"
    text body_encoding
    integer original_size
    integer truncated
  }
  INBOX_DO_REPLAYS {
    text id PK "event id, colon, sequence"
    text event_id
    text target_url
    integer status "null when the request failed"
    integer duration_ms
    text response_snippet "first 2 KB"
    text error
    integer created_at
  }
  INBOX_DO_SETTINGS {
    text key PK
    text value "name, custom response, created_at"
  }
  REGISTRY_DO_INBOXES {
    text id PK
    text name
    integer created_at
    integer last_event_at
    integer approx_count "reported about every 60 s"
  }
  INBOX_DO_EVENTS ||--o{ INBOX_DO_REPLAYS : "replayed as"
  REGISTRY_DO_INBOXES ||--|| INBOX_DO_SETTINGS : "mirrors the name of"
```

`INBOX_DO_EVENTS`, `INBOX_DO_REPLAYS` and `INBOX_DO_SETTINGS` live in the inbox's own object; `REGISTRY_DO_INBOXES` lives in the single registry object. The registry's counts are approximate by design.

## Free plan write budget

The Free plan allows 100,000 Durable Object rows written a day, so writes are the scarcest resource.

| Operation              | Rows written                 | Why it is cheap                                                                                                   |
| ---------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Ingest at steady state | 1                            | A maintained row counter avoids `COUNT(*)`; settings are cached in memory.                                        |
| Trim over the cap      | one batch, not one per event | Trimming waits until the table is cap plus about 10%, then deletes down to the cap.                               |
| Alarm                  | 1 per `setAlarm`             | One alarm serves both the daily cleanup and the WebSocket auth deadline, and is only rewritten when it must move. |
| Registry report        | 1                            | At most once a minute per inbox.                                                                                  |

When Cloudflare reports a quota error, the Worker maps it by exact message to `503 quota` with the next reset time (00:00 UTC), and the dashboard shows a banner.

## Invariants

Rules that must keep holding. Most are covered by a test; a change that breaks one needs an explicit decision, not a quiet edit.

1. **Verify before you touch.** An inbox id's signature is verified in the Worker before any Durable Object stub is created (`tests/worker/inbox-id.test.ts`).
2. **Ingest never parses JSON** and reads the body as a bounded stream: at most 256 KB are kept and the event is flagged `truncated`, and a huge or endless chunked body is cut off early.
3. **Never log request content.** Logs are one JSON line with route, status, an 8 character inbox prefix and an error code. No bodies, headers, tokens, full ids or raw error messages (`tests/worker/logging.test.ts`).
4. **The admin token never appears in a URL or a CLI flag.** It travels in `Authorization` or the first WebSocket message only.
5. **Errors have one shape.** `{ code, message, retryAfter?, resetAt? }`, status from `ERROR_STATUS`. Internal error text is never echoed.
6. **Constants live in `src/shared/constants.ts`.** No inline limits, header names, close codes or timings.
7. **Event ids are monotonic in processing order**, even when many events share a millisecond.
8. **Replay never reaches private networks and never follows redirects.** The validator is `src/worker/replay/ssrf.ts`.
9. **Deletes are irreversible.** A deleted inbox keeps only a tombstone so its URL answers `410`, and events cannot be recovered.
10. **Writes are budgeted.** Steady-state ingest writes one row; any change that adds a write per request needs the budget table above updated and a `write-budget` test.
11. **Wire contract changes move together.** `contract.ts`, worker, client, CLI and `docs/reference` change in one commit series.
12. **The CLI sends a stored token only to the origin it was issued for.**

## Where to change what

| I want to...                       | Start here                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| Add or change an API route         | `src/worker/api/routes.ts`, then `src/shared/contract.ts`                              |
| Change what is stored for an event | `src/worker/inbox/events.ts` (schema), `src/worker/ingest/ingest.ts`                   |
| Change a limit or timing           | `src/shared/constants.ts`                                                              |
| Change the live protocol           | `src/worker/live/live.ts`, `src/client/features/live/connection.ts`, `cli/src/live.ts` |
| Change replay rules                | `src/worker/replay/ssrf.ts`, `src/worker/replay/replay.ts`                             |
| Change quota handling              | `src/worker/limits/quota.ts`                                                           |
| Change the dashboard look          | `src/client/tokens.css`, then `src/client/ui/`                                         |
| Add a CLI command                  | `cli/src/args.ts`, `cli/src/commands/`                                                 |
