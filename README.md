<div align="center">

<img src="docs/images/logo.svg" alt="Weir logo" width="96" height="96">

# Weir

**A webhook inbox that runs in your own Cloudflare account.**<br>
Give Stripe, GitHub or any sender a URL. Read every request that arrives, replay it, or forward it to localhost.

<br>

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/whoisjayd/weir)

<br>

<a href="https://github.com/whoisjayd/weir/actions/workflows/ci.yml"><img src="https://github.com/whoisjayd/weir/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a> <img src="https://img.shields.io/badge/license-GPL--3.0--or--later-0f766e?style=flat-square" alt="License: GPL-3.0-or-later"> <img src="https://img.shields.io/badge/Cloudflare-Free%20plan-f38020?style=flat-square" alt="Runs on the Cloudflare Free plan"> <img src="https://img.shields.io/badge/telemetry-none-0f766e?style=flat-square" alt="No telemetry"> <img src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square" alt="TypeScript, strict mode">

<br>

[**Website**](https://useweir.cv) &nbsp;·&nbsp; [**Quick start**](#quick-start) &nbsp;·&nbsp; [**What you get**](#what-you-get) &nbsp;·&nbsp; [**CLI**](#forward-webhooks-to-localhost) &nbsp;·&nbsp; [**How it works**](#how-it-works) &nbsp;·&nbsp; [**Compare**](#how-weir-compares) &nbsp;·&nbsp; [**Docs**](docs/index.mdx)

<br>

<img src="docs/images/demo.gif" alt="A 15 second tour of Weir: sign in, open an inbox, watch a Stripe, a GitHub and a ping request arrive live, open the Stripe event, reveal the masked stripe-signature header, and open Replay." width="900">

<sub>Three requests arrive live, then the Stripe event is opened and its masked signature header is revealed. Recorded on a local run with made-up payloads.</sub>

</div>

<br>

Weir is one Cloudflare Worker, two SQLite-backed Durable Objects and a React dashboard served as static assets. You deploy it to your own account, set one secret, and get a URL per inbox: `https://<your-worker>/i/<id>.<signature>`.

Every request sent to that URL is stored with its method, path, query string, headers and body (the first 256 KB). It shows up in the dashboard, over a WebSocket, as it arrives. There is no server to keep running, no database to provision, no sign-up, and nothing to pay as long as you stay inside the Workers Free plan.

Weir **receives** webhooks. It does not retry, queue, transform or guarantee delivery. [What Weir is not](#what-weir-is-not) lists the rest.

**Why not the others?** webhook.site you rent, webhook-tester you run on a machine, Hookdeck is a delivery platform. Weir is one you deploy once into a Cloudflare account you already have, and it costs nothing while you stay on the Free plan. [The comparison](#how-weir-compares) has the details.

## Three ideas

You need only three terms to use Weir.

- **An inbox** is one URL that collects requests. You make one per sender or per project. You can have 20.
- **An event** is one request that reached an inbox: method, path, query, headers and the first 256 KB of the body.
- **A signed id** is the `<22 characters>.<22 characters>` part of the inbox URL. The second half is an HMAC of the first, made with a key derived from your `ADMIN_TOKEN`. A URL someone guessed fails the check and gets `404` before any storage is touched. Anyone holding the URL can send to the inbox, but only the admin token reads from it.

## Quick start

1. Press **Deploy to Cloudflare** above and sign in. If the button fails, [deploy by hand](docs/guides/deploy.mdx): clone, `npm ci`, `npx wrangler login`, `npm run build`, `npm run deploy`, then `npx wrangler secret put ADMIN_TOKEN`.
2. When asked for `ADMIN_TOKEN`, paste a random string of at least 24 characters. `openssl rand -hex 24` makes one.
3. Open the address Cloudflare gives you, sign in with that token, and create an inbox.
4. Copy the inbox URL and send it a request:

```sh
curl -i -X POST "<INBOX_URL>/hello?source=readme" \
  -H "content-type: application/json" \
  -d '{"message":"hello from curl"}'
```

You get `200` back with an `x-weir-event-id` header, and the request is in the dashboard within a moment.

<details>
<summary><b>Deploy by hand instead</b></summary>

<br>

You need Node.js 22 or newer and a Cloudflare account.

```sh
git clone https://github.com/whoisjayd/weir.git
cd weir
npm ci
npx wrangler login
npm run build
npm run deploy
npx wrangler secret put ADMIN_TOKEN
```

Deploy first, then set the token. Until the token is set, every API and ingest call answers `503 setup_required`, and `GET /healthz` reports `"setup": "setup_required"`. More in the [deploy guide](docs/guides/deploy.mdx).

</details>

### What do you want to do?

| I want to...                                | Do this                                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| See what Stripe or GitHub really sends      | Paste the inbox URL into their webhook settings, trigger a test event, open it           |
| Check a signature header without leaking it | Open the Headers tab. `stripe-signature` and friends show as dots until you press Reveal |
| Make a sender think the call succeeded      | Inbox, **Response**: set the status, content type and body it gets back                  |
| Re-send a stored event to my staging server | Open the event, **Replay**, enter the URL                                                |
| Develop a handler on my laptop              | `weir forward <inbox> --to http://localhost:3000/webhooks`                               |
| Reproduce a request in a terminal           | Press `c` on an event to copy it as a `curl` command                                     |
| Script against my events                    | `weir events <inbox> --json`, or the [HTTP API](docs/reference/http-api.mdx)             |

## What you get

### What is stored for each request

| Field        | Detail                                                                                                          |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| Method, path | Any method. `OPTIONS` preflights are answered but not stored.                                                   |
| Query string | Kept as sent, including a bare `?`.                                                                             |
| Headers      | All of them except `cf-*`, `x-forwarded-*` and `x-real-ip`, which describe Cloudflare's edge, not the sender.   |
| Body         | The first 256 KB. A larger body is cut and the event is marked truncated. It is never parsed as JSON on ingest. |
| Size, time   | Body size in bytes and the arrival time.                                                                        |

Events older than `RETENTION_DAYS` (default 7) are deleted by a daily cleanup. Each inbox keeps at most `MAX_EVENTS_PER_INBOX` events (default 500).

### In the dashboard

- **Live feed.** New events appear over a WebSocket, newest first, with a status light that shows when it is reconnecting.
- **Body view.** JSON as a collapsible tree, or raw text. Very deep or very large JSON falls back to raw text so the tab never freezes.
- **Header masking.** The values of `authorization`, `cookie`, `x-api-key`, `stripe-signature`, `x-hub-signature-256`, `x-slack-signature` and nine more are shown as dots until you press Reveal. This is display only: the stored value is real. See [header masking](docs/reference/header-masking.mdx).
- **Replay.** Send a stored event to any public `http` or `https` URL (10 seconds, 10 replays a minute per inbox). The status and the first 2 KB of the answer are kept as a history. Localhost, private ranges and your own Weir are refused.
- **Custom response.** Per inbox, choose the status (200 to 599), content type and body (up to 4 KB) that senders get back, for senders that check the answer.
- **Copy as cURL.** Turns a stored request into a runnable `curl` command.
- **Filter.** Search by method, path or query.
- **Themes and phones.** Dark and light, and a layout that works at 390 px wide.

<div align="center">
<table>
  <tr>
    <td width="50%" align="center"><img src="docs/images/headers.png" alt="The Headers tab: authorization and stripe-signature show as dots, with a Reveal 2 sensitive values button."></td>
    <td width="50%" align="center"><img src="docs/images/replay.png" alt="The Replay tab of an event, with a target URL field and a history of earlier replays."></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Sensitive headers stay masked</b> until you reveal them.</sub></td>
    <td align="center"><sub><b>Replay</b> a stored request and keep the answers.</sub></td>
  </tr>
</table>
</div>

<details>
<summary><b>Keyboard shortcuts</b></summary>

<br>

| Key   | Action                          |
| ----- | ------------------------------- |
| `j`   | Open the next, older event      |
| `k`   | Open the previous, newer event  |
| `c`   | Copy the selected event as cURL |
| `r`   | Go to Replay and focus the URL  |
| `/`   | Focus the event filter          |
| `?`   | Show this list                  |
| `Esc` | Close a dialog or drawer        |

</details>

### What Weir is not

- **Not a delivery service.** It does not retry, queue or fan out. If your sender needs a reliable receiver, use Weir to debug the payload and something else to run production.
- **Not unlimited.** 20 inboxes, 120 requests a minute per inbox, and the Free plan's daily limits. See [Free plan limits](#free-plan-limits).
- **Not multi-user.** One admin token gives full access to every inbox. There are no accounts, roles or teams.
- **Not a permanent archive.** Events are deleted after 1 to 30 days and when an inbox passes its cap.
- **Not for secrets you cannot lose.** Payloads and headers, including any signatures and tokens senders include, are stored in plain form in your account.

## Forward webhooks to localhost

Cloudflare cannot reach your laptop, so the `weir` CLI does it. It watches an inbox over the live feed and posts each new request to a URL on your machine, in order. It needs Node.js 22 or newer and has no runtime dependencies.

```sh
weir login --url <YOUR_WORKER_URL>
weir inboxes
weir forward <INBOX_ID> --to http://localhost:3000/webhooks
```

| Command                                             | What it does                                          |
| --------------------------------------------------- | ----------------------------------------------------- |
| `weir login`                                        | Saves your address and token (hidden prompt or stdin) |
| `weir inboxes`                                      | Lists your inboxes                                    |
| `weir events <inbox>`                               | Lists recent events                                   |
| `weir tail <inbox>`                                 | Prints events as they arrive                          |
| `weir forward <inbox> --to <url> [--preserve-path]` | Sends each new event to `<url>`                       |

Real output from a local run, after three test requests:

```text
$ weir events <INBOX_ID>
ID               TIME                 METHOD  PATH       TYPE               SIZE
00mxj1hx69-0000  2026-12-11 19:16:40  GET     /ping?so…  -                   0 B
00mxj1hvzc-0000  2026-12-11 19:16:38  POST    /github    application/json  138 B
00mxj1husi-0000  2026-12-11 19:16:37  POST    /stripe    application/json  142 B
```

Long values are cut to the terminal width; `--json` prints everything.

The token is never a command-line flag, so it stays out of your shell history and process list. A saved token is only ever sent to the address it was issued for, and `forward` refuses a target that points back at your Weir. Global flags are `--json`, `--plain`, `--no-color`, `-q`, `-v` and `--url`. Exit codes are fixed (`0` ok, `2` usage, `3` auth, `4` network, `5` not found, `6` rate limited, `130` Ctrl+C). See the [CLI reference](docs/reference/cli.mdx).

<details>
<summary><b>Install the CLI</b></summary>

<br>

It needs Node.js 22 or newer:

```sh
npm install -g weir-cli
```

</details>

## How it works

```mermaid
flowchart LR
  subgraph out [Outside]
    S["Senders<br/>Stripe, GitHub, curl"]
    D["Dashboard<br/>in a browser"]
    C["weir CLI"]
    T["Replay targets<br/>public URLs"]
    L["Your app<br/>localhost"]
  end

  subgraph cf [Your Cloudflare account, Workers Free plan]
    W["Worker"]
    A[("Static assets<br/>dashboard")]
    I["Inbox object<br/>one per inbox, SQLite"]
    R["Registry object<br/>list of inboxes"]
  end

  S -- "POST /i/id" --> W
  D -- "API and live feed" --> W
  C -- "API and live feed" --> W
  W --> A
  W -- "verified requests" --> I
  I -- "counts, once a minute" --> R
  I -- "replay" --> T
  C -- "forward" --> L
```

One webhook, step by step:

```mermaid
sequenceDiagram
  autonumber
  participant S as Sender
  participant W as Worker
  participant I as Inbox object
  participant D as Dashboards and CLIs

  S->>W: POST /i/{id}.{signature}/path?query
  W->>W: verify the HMAC signature
  alt forged, malformed or unsigned id
    W-->>S: 404 (no Durable Object touched)
  else valid
    W->>I: hand over the request
    I->>I: rate limit, 120 per minute per inbox
    I->>I: read the body, cap at 256 KB
    I->>I: store the event, trim if over the cap
    I-->>S: the inbox response, 200 by default, with x-weir-event-id
    I->>D: push the event over open WebSockets
  end
```

- **Inbox ids are signed.** The Worker checks the signature before it touches any storage, so a guessed URL costs a `404` and nothing else. Changing the admin token invalidates every old URL.
- **One Durable Object per inbox.** It stores the event in its own SQLite database, applies the rate limit, pushes the event to open WebSockets and runs the daily cleanup. Inboxes cannot see each other.
- **One registry object.** It holds the inbox list so the dashboard does not have to wake every inbox. Inboxes report their counts to it about once a minute.
- **Writes are budgeted.** The Free plan allows 100,000 Durable Object rows written a day, and deletes and alarms count. A normal request writes one row, and old events are trimmed in batches instead of on every insert.

The request-by-request sequences, the data model, the write budget and the numbered rules that must keep holding are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Configuration

Three settings, all on the Worker. Details in [Configuration](docs/reference/configuration.mdx).

| Name                   | Required | Default | Allowed                                      |
| ---------------------- | -------- | ------- | -------------------------------------------- |
| `ADMIN_TOKEN`          | Yes      | None    | At least 24 characters. Set it as a secret.  |
| `RETENTION_DAYS`       | No       | 7       | 1 to 30. Out-of-range values are clamped.    |
| `MAX_EVENTS_PER_INBOX` | No       | 500     | 50 to 2000. Out-of-range values are clamped. |

## How Weir compares

|                     | **Weir**                                   | webhook.site                                            | Hookdeck Inspect                       | webhook-tester                                |
| ------------------- | ------------------------------------------ | ------------------------------------------------------- | -------------------------------------- | --------------------------------------------- |
| **Runs on**         | Your Cloudflare account                    | Their cloud                                             | Their cloud                            | Your machine or server                        |
| **Accounts**        | None, one admin token                      | None for free URLs                                      | None to start                          | None                                          |
| **Free history**    | 1 to 30 days, up to 2,000 events per inbox | Free URLs expire after 7 days, about 50 to 100 requests | 3 days, 10,000 events a month          | In memory by default, Redis or files optional |
| **Custom response** | Yes                                        | Editable default response, workflows are paid           | No                                     | Yes                                           |
| **Cost**            | $0 on the Cloudflare Free plan             | Free tier, paid plans from $9 a month                   | Free tier, paid plans from $39 a month | $0, you host it                               |

<sub>Compared in December 2026 using each project's own documentation. They change; check before you decide.</sub>

**Pick something else when:** you want zero setup ([webhook.site](https://webhook.site)), you need retries and production delivery ([Hookdeck](https://hookdeck.com)), or you would rather run one binary yourself ([webhook-tester](https://github.com/tarampampam/webhook-tester)).

## Free plan limits

Weir is built to fit inside the Cloudflare Workers Free plan. When a daily limit is reached it answers `503 quota`, shows a banner with the reset time in your local time, and waits. It never bills you.

| Cloudflare Free plan limit  | Amount           | What Weir does                                        |
| --------------------------- | ---------------- | ----------------------------------------------------- |
| Worker requests             | 100,000 a day    | Answers `503 quota` until 00:00 UTC.                  |
| Durable Object requests     | 100,000 a day    | Same.                                                 |
| Durable Object rows written | 100,000 a day    | Same. Weir keeps writes to about one row per request. |
| Durable Object rows read    | 5 million a day  | Same.                                                 |
| Storage                     | 5 GB per account | Trims old events when an inbox passes its cap.        |
| CPU time                    | 10 ms a request  | Ingest does no JSON parsing and no heavy work.        |

Weir adds its own limits: 20 inboxes (`409 limit_reached` after that), 120 ingested requests a minute per inbox (`429 rate_limited` with `Retry-After`), 256 KB stored per body, and 10 replays a minute per inbox. The daily reset is 00:00 UTC, and the quota error can linger 20 to 35 minutes after. See [Limits](docs/reference/limits.mdx) and [Free plan limits](docs/explanation/free-plan-limits.mdx).

## Security and privacy

- Payloads, including any secrets senders put in headers, are stored in your Cloudflare account for the retention period.
- Anyone with the admin token has full access. Anyone with an inbox URL can send to that inbox but cannot read from it.
- The token travels only in an `Authorization` header or the first WebSocket message, never in a URL. The WebSocket must authenticate within 5 seconds or it is closed with code 4401.
- Replay refuses private, loopback and link-local targets and never follows redirects. A Worker cannot check for DNS rebinding, so replay only to targets you trust.
- The dashboard never uses `dangerouslySetInnerHTML`, and event bodies are shown as text.
- No telemetry, no analytics, no web fonts, no CDNs. The only outside requests Weir makes are replays to URLs you choose.

Read the [security model](docs/explanation/security-model.mdx). To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Tested

Run on the code in this repository before release:

| What                  | Result                                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Unit and Worker tests | 471 pass (`npm test`, real Durable Objects in workerd). The replay target validator has a 303-row table.                   |
| CLI tests             | 88 tests, 86 pass, 2 skipped on Windows (Ctrl+C and file permissions)                                                      |
| Static checks         | Biome and `tsc` strict, `npm audit --omit=dev` finds 0 vulnerabilities                                                     |
| Deploy                | `wrangler deploy --dry-run` succeeds (58 KiB, 3 bindings)                                                                  |
| Bundle                | Dashboard 91.0 KiB gzipped against a 250 KiB budget                                                                        |
| Load                  | On `wrangler dev` on one machine: 200 of 200 requests accepted and received live, 0 out of order, p50 9.9 ms, p95 12.0 ms  |
| Accessibility         | axe scans found 0 violations on sign-in, list, body, headers, replay, settings, shortcuts, light theme and a 390 px layout |

Checked on a deployed Worker in December 2026:

| What                      | Result                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| API, ingest and live feed | Every method, sub-paths, the 256 KB cut, custom responses, pagination, rate limits, the 20 inbox cap, clear and delete all behaved as documented |
| Replay                    | A public target records its status. Localhost, private and metadata addresses, other schemes and Weir itself are refused                         |
| Dashboard                 | Sign-in, live events, header masking, replay, filtering, custom response, clear, delete and a phone-width layout, in Edge                        |
| CLI                       | `weir-cli` 0.1.0 from npm: `login`, `inboxes`, `events`, `tail` and `forward`                                                                    |
| Load                      | 200 requests at 20 a second: 200 accepted and 200 received live, p50 92 ms, p95 487 ms to the live feed                                          |

Two things to know:

- The Deploy to Cloudflare button failed in one attempt with `response missing default_environment.script`, and the cause is not confirmed. Deploying by hand works and is the tested path.
- A socket that never signs in is refused after 5 seconds, but its close can reach the client about 10 seconds later.

## The name

A weir is a low dam across a river. Water still flows over it, but you can measure what passes. Weir does that for webhooks: everything gets through, and you can see all of it.

## Project layout

```text
src/shared/       Limits, header names, routes and the wire types shared by Worker, dashboard and CLI
src/worker/       The Worker
  index.ts          Router: /healthz, /api, /i, /ws, then static assets
  api/              Control plane routes and the public ingest route
  ingest/           Streaming, size-bounded request capture
  inbox/            Inbox Durable Object: events, replays, settings, alarm
  registry/         Registry Durable Object: the inbox list
  limits/           Rate limit, env-driven quotas, Cloudflare quota error handling
  auth/             Admin token checks and signed inbox ids
  replay/           Replay executor and the target validator
  live/             WebSocket upgrade and the live feed
src/client/       React dashboard, one folder per feature
cli/              The weir CLI: own package.json, one bundled file, no runtime dependencies
tests/            node (pure code), worker (workerd, real Durable Objects)
docs/             The Mintlify documentation site and README images
scripts/          Bundle-size check, load script, commit message hook
```

## Develop

```sh
npm ci
cp .dev.vars.example .dev.vars      # set ADMIN_TOKEN
npm run build
npx wrangler dev --port 8794
```

| Command                                                                               | What it does                                                       |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `npm run check`                                                                       | Biome, then `tsc --noEmit`                                         |
| `npm test`                                                                            | All tests (vitest, two projects: `node` and `worker`)              |
| `npm run build`                                                                       | Build the dashboard                                                |
| `node scripts/check-bundle-size.mjs`                                                  | Fail if the dashboard passes 250 KiB gzipped                       |
| `npm --prefix cli test`                                                               | Build and test the CLI                                             |
| `npx wrangler deploy --dry-run`                                                       | Check the deploy without uploading                                 |
| `node scripts/load.mjs --url http://127.0.0.1:8794 --count 200 --rate 20 --inboxes 2` | Ordered burst test against a running instance (needs `WEIR_TOKEN`) |

`npm run dev` starts Vite for the dashboard only. For the whole app use `wrangler dev` after a build.

## Maintain your copy

<details>
<summary><b>Update</b></summary>

<br>

The Deploy button makes a copy of the repository, not a fork. To update it, add this repository as `upstream`, merge and push:

```sh
git remote add upstream https://github.com/whoisjayd/weir.git
git fetch upstream
git merge upstream/main
git push origin main
```

</details>

<details>
<summary><b>Uninstall</b></summary>

<br>

Delete the Worker in the Cloudflare dashboard, check that no Weir Durable Object namespaces remain, and delete your copy of the repository. Stored events are removed with the Worker's data. See [Uninstall](docs/guides/uninstall.mdx).

</details>

<details>
<summary><b>Troubleshooting</b></summary>

<br>

| Symptom                                 | Likely cause                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| Every call returns `503 setup_required` | `ADMIN_TOKEN` is missing, shorter than 24 characters or still the placeholder |
| `401`                                   | Wrong or missing token. Check for a trailing space or newline                 |
| `503 quota`                             | A Free plan daily limit was reached. It clears after 00:00 UTC                |
| Old inbox URLs return `404`             | The admin token changed, which invalidates every signed id                    |
| `429`                                   | More than 120 requests a minute to one inbox                                  |
| `410`                                   | The inbox was deleted                                                         |
| Replay says `invalid_target`            | The target is not a public `http` or `https` URL                              |

The full list is in [Troubleshooting](docs/troubleshooting.mdx).

</details>

## Documentation

|                                                  |                                                                                  |
| ------------------------------------------------ | -------------------------------------------------------------------------------- |
| [Quickstart](docs/quickstart.mdx)                | The same steps with more detail                                                  |
| [Guides](docs/guides/deploy.mdx)                 | Deploy, set the token, custom responses, forward to localhost, update, uninstall |
| [Reference](docs/reference/http-api.mdx)         | HTTP API, CLI, configuration, header masking, live feed protocol                 |
| [Explanation](docs/explanation/architecture.mdx) | Architecture, security model, free plan limits, the deploy contract              |
| [FAQ](docs/faq.mdx)                              | Short answers to common questions                                                |
| [llms.txt](docs/llms.txt)                        | A summary of Weir and its API for AI agents and tools                            |

The docs site is built with Mintlify. Preview it with `npx mint dev` from `docs/`, using Node 20.17 to 24.

## Contributing

Pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and [AGENTS.md](AGENTS.md) if you use a coding agent. This project follows the [code of conduct](CODE_OF_CONDUCT.md). See the [changelog](CHANGELOG.md) for what changed.

<div align="center">

[GPL-3.0-or-later](LICENSE) © Jaydeep Solanki

</div>
