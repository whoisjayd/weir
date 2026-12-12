<div align="center">

<img src="docs/images/logo.svg" alt="Weir logo" width="88" height="88">

<h1>Weir</h1>

<h3>Your own webhook inbox, in your own Cloudflare account.</h3>

Point Stripe, GitHub or any sender at a URL. Watch every request arrive, open it, replay it,<br>
or forward it to your laptop. No server to run and nothing to pay on the Free plan.

<br>

<a href="https://deploy.workers.cloudflare.com/?url=https://github.com/whoisjayd/weir"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare" height="36"></a>

<br>

<a href="https://useweir.cv"><b>Website</b></a> &nbsp;·&nbsp; <a href="#quick-start">Quick start</a> &nbsp;·&nbsp; <a href="#features">Features</a> &nbsp;·&nbsp; <a href="#forward-to-localhost">CLI</a> &nbsp;·&nbsp; <a href="#how-it-works">How it works</a> &nbsp;·&nbsp; <a href="#how-weir-compares">Compare</a>

<br>

<a href="https://github.com/whoisjayd/weir/actions/workflows/ci.yml"><img src="https://github.com/whoisjayd/weir/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
<a href="https://www.npmjs.com/package/weir-cli"><img src="https://img.shields.io/npm/v/weir-cli?style=flat-square&label=weir-cli&color=0f766e" alt="weir-cli on npm"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--or--later-0f766e?style=flat-square" alt="License: GPL-3.0-or-later"></a>
<img src="https://img.shields.io/badge/telemetry-none-0f766e?style=flat-square" alt="No telemetry">

<br><br>

<img src="docs/images/demo.gif" alt="A 15 second tour of Weir: create an inbox, watch a Stripe, a GitHub and a ping request arrive live, open the Stripe event, reveal the masked stripe-signature header, and open Replay." width="920">

</div>

## Why Weir

Debugging a webhook usually means pasting your payloads into someone else's website, or keeping a tunnel and a server alive. Weir is a third option: a private inbox that you deploy once and leave running.

<table>
  <tr>
    <td width="33%" valign="top"><h4>Yours</h4>Payloads stay in your Cloudflare account. No sign-up, no analytics, no third-party assets.</td>
    <td width="33%" valign="top"><h4>Free to run</h4>Built to fit the Workers Free plan. At a daily limit it pauses until 00:00 UTC. It never sends a bill.</td>
    <td width="33%" valign="top"><h4>Always on</h4>No process to restart and no database to manage. The URL works while your laptop is closed.</td>
  </tr>
</table>

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/dashboard.png" alt="The dashboard with a Stripe event open: the event list on the left and the JSON body as a tree on the right.">
      <h4>Live inbox</h4>
      Requests appear the moment they arrive, with the body as a collapsible JSON tree or raw text. Filter by method, path or text.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/headers.png" alt="The Headers tab: authorization and stripe-signature show as dots, with a reveal button.">
      <h4>Safe to screen share</h4>
      Signatures, tokens and cookies stay masked until you reveal them. Copy any request as a <code>curl</code> command.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/replay.png" alt="The Replay tab with a target URL field and a history of earlier replays.">
      <h4>Replay</h4>
      Send a stored request to any public URL and keep the status and response. Private and local addresses are refused.
    </td>
    <td width="50%" valign="top" align="center">
      <img src="docs/images/mobile-event.png" alt="The dashboard on a phone showing one Stripe event." width="190">
      <h4 align="left">Works on your phone</h4>
      <p align="left">Check what a sender did from anywhere, in light or dark.</p>
    </td>
  </tr>
</table>

Also in the box:

- **Custom responses.** Choose the status, content type and body each sender gets back.
- **Signed inbox URLs.** A guessed URL gets a `404` before any storage is touched.
- **Up to 20 inboxes**, one for each sender or project, with automatic cleanup after 1 to 30 days.
- **An HTTP API and a live WebSocket feed** for your own scripts and tools.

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

## Quick start

**1. Deploy.** Press **Deploy to Cloudflare**, sign in, and set `ADMIN_TOKEN` to a random string of at least 24 characters (`openssl rand -hex 24` makes one).

> [!NOTE]
> The button failed in one of our attempts. If it fails for you, [deploy by hand](docs/guides/deploy.mdx). It takes a few minutes and is the tested path.

<details>
<summary><b>Deploy by hand</b></summary>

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

Until the token is set, every API and ingest call answers `503 setup_required`.

</details>

**2. Create an inbox.** Open your Worker's address, sign in with the token and name your first inbox.

**3. Send it something.**

```sh
curl -X POST "<INBOX_URL>/hello?source=readme" \
  -H "content-type: application/json" \
  -d '{"message":"hello from curl"}'
```

It is in your dashboard before you switch windows. Now paste the same URL into Stripe, GitHub or whatever you are debugging.

## Forward to localhost

Cloudflare cannot reach your laptop, so the CLI brings the webhooks to you, live and in order.

```sh
npm install -g weir-cli
weir login --url <YOUR_WORKER_URL>
weir forward <INBOX_ID> --to http://localhost:3000/webhooks
```

| Command                                             | What it does                                          |
| --------------------------------------------------- | ----------------------------------------------------- |
| `weir login`                                        | Saves your address and token (hidden prompt or stdin) |
| `weir inboxes`                                      | Lists your inboxes                                    |
| `weir events <inbox>`                               | Lists recent events                                   |
| `weir tail <inbox>`                                 | Prints events as they arrive                          |
| `weir forward <inbox> --to <url> [--preserve-path]` | Sends each new event to `<url>`                       |

Every command takes `--json` for scripts, exit codes are stable, and the token is never a command-line flag. See the [CLI reference](docs/reference/cli.mdx).

## How it works

One Worker, two SQLite-backed Durable Objects and a static dashboard.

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

<details>
<summary><b>One webhook, step by step</b></summary>

<br>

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

</details>

Each inbox is its own Durable Object, so inboxes cannot see each other. The signature is checked before any storage is touched, and a normal request writes a single row. [ARCHITECTURE.md](ARCHITECTURE.md) has the sequences, data model and write budget.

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

## Good to know

Weir **receives** webhooks. It is a debugging inbox, not a delivery service: it does not retry, queue or fan out. One admin token opens every inbox, so it is made for one person or a team that shares a secret. Payloads are stored unencrypted by Weir in your account until they expire.

<details>
<summary><b>Limits</b></summary>

<br>

| Limit                 | Value                               |
| --------------------- | ----------------------------------- |
| Inboxes               | 20                                  |
| Requests per inbox    | 120 a minute, then `429`            |
| Stored body           | 256 KB, larger bodies are truncated |
| Replays per inbox     | 10 a minute                         |
| Events kept per inbox | 50 to 2,000 (default 500)           |
| Retention             | 1 to 30 days (default 7)            |

| Cloudflare Free plan limit  | Amount           | What Weir does                                        |
| --------------------------- | ---------------- | ----------------------------------------------------- |
| Worker requests             | 100,000 a day    | Answers `503 quota` until 00:00 UTC.                  |
| Durable Object requests     | 100,000 a day    | Same.                                                 |
| Durable Object rows written | 100,000 a day    | Same. Weir keeps writes to about one row per request. |
| Durable Object rows read    | 5 million a day  | Same.                                                 |
| Storage                     | 5 GB per account | Trims old events when an inbox passes its cap.        |
| CPU time                    | 10 ms a request  | Ingest does no JSON parsing and no heavy work.        |

See [Limits](docs/reference/limits.mdx) and [Free plan limits](docs/explanation/free-plan-limits.mdx).

</details>

<details>
<summary><b>Configuration</b></summary>

<br>

| Name                   | Required | Default | Allowed                |
| ---------------------- | -------- | ------- | ---------------------- |
| `ADMIN_TOKEN`          | Yes      | None    | At least 24 characters |
| `RETENTION_DAYS`       | No       | 7       | 1 to 30                |
| `MAX_EVENTS_PER_INBOX` | No       | 500     | 50 to 2000             |

</details>

<details>
<summary><b>Security</b></summary>

<br>

- The token travels only in an `Authorization` header or the first WebSocket message, never in a URL.
- Anyone with an inbox URL can send to that inbox but cannot read from it. Changing the admin token invalidates every inbox URL.
- Replay refuses private, loopback and link-local targets and never follows redirects. A Worker cannot check for DNS rebinding, so replay only to targets you trust.
- Event bodies are shown as text. No telemetry, web fonts or CDNs.

Read the [security model](docs/explanation/security-model.mdx). Report a vulnerability through [SECURITY.md](SECURITY.md).

</details>

<details>
<summary><b>What has been tested</b></summary>

<br>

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

</details>

<details>
<summary><b>Update or remove your copy</b></summary>

<br>

The Deploy button makes a copy of the repository, not a fork. To update it:

```sh
git remote add upstream https://github.com/whoisjayd/weir.git
git fetch upstream
git merge upstream/main
git push origin main
```

To remove Weir, delete the Worker in the Cloudflare dashboard. See [Uninstall](docs/guides/uninstall.mdx).

</details>

## Documentation

Everything is at **[useweir.cv](https://useweir.cv)**: [quickstart](https://useweir.cv/quickstart), [HTTP API](https://useweir.cv/reference/http-api), [CLI](https://useweir.cv/reference/cli), [troubleshooting](https://useweir.cv/troubleshooting), [FAQ](https://useweir.cv/faq) and [llms.txt](https://useweir.cv/llms.txt) for AI agents.

## Contributing

Pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), and [AGENTS.md](AGENTS.md) if you use a coding agent. This project follows a [code of conduct](CODE_OF_CONDUCT.md), and the [changelog](CHANGELOG.md) lists what changed.

<details>
<summary><b>Develop locally</b></summary>

<br>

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

```text
src/shared/ Limits, header names, routes and the wire types shared by Worker, dashboard and CLI
src/worker/ The Worker
index.ts Router: /healthz, /api, /i, /ws, then static assets
api/ Control plane routes and the public ingest route
ingest/ Streaming, size-bounded request capture
inbox/ Inbox Durable Object: events, replays, settings, alarm
registry/ Registry Durable Object: the inbox list
limits/ Rate limit, env-driven quotas, Cloudflare quota error handling
auth/ Admin token checks and signed inbox ids
replay/ Replay executor and the target validator
live/ WebSocket upgrade and the live feed
src/client/ React dashboard, one folder per feature
cli/ The weir CLI: own package.json, one bundled file, no runtime dependencies
tests/ node (pure code), worker (workerd, real Durable Objects)
docs/ The Mintlify documentation site and README images
scripts/ Bundle-size check, load script, commit message hook

```

</details>

The name: a weir is a low dam across a river. Water still flows over it, and you can measure everything that passes.

<div align="center">

<br>

**If Weir saves you a debugging session, a star helps others find it.**

[GPL-3.0-or-later](LICENSE) © Jaydeep Solanki

</div>
```
