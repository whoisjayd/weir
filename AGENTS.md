# AGENTS.md

Weir is a self-hostable webhook inbox for the Cloudflare Workers **Free plan**. One Worker, two SQLite-backed Durable Objects, a React dashboard served as static assets, and a dependency-free `weir` CLI. The README is for users; this file is for agents and contributors. Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing behaviour: it has the request sequences, the data model, the write budget and the numbered invariants. This is the only AGENTS.md; it applies everywhere.

## Commands (run from the repo root)

| Task            | Command                                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Install         | `npm ci` and `npm --prefix cli ci`                                                                                          |
| Lint and types  | `npm run check` (Biome, then `tsc --noEmit`); `npm run format` to auto-fix                                                  |
| All tests       | `npm test` (vitest, two projects: `node` and `worker`)                                                                      |
| One file        | `npx vitest run tests/worker/ingest.test.ts`                                                                                |
| One test        | `npx vitest run tests/worker/ingest.test.ts -t "part of the test name"`                                                     |
| One project     | `npx vitest run --project worker`                                                                                           |
| CLI tests       | `npm --prefix cli test` (rebuilds `cli/dist/weir.js` first, about 25 s)                                                     |
| CLI types       | `npm --prefix cli run typecheck`                                                                                            |
| Build dashboard | `npm run build` then `node scripts/check-bundle-size.mjs` (budget 250 KiB gzipped)                                          |
| Deploy dry run  | `npx wrangler deploy --dry-run` (run after any `wrangler.jsonc` change)                                                     |
| Run locally     | copy `.dev.vars.example` to `.dev.vars`, set `ADMIN_TOKEN`, `npm run build`, `npx wrangler dev --port 8794`                 |
| Load check      | `WEIR_TOKEN=... node scripts/load.mjs --url http://127.0.0.1:8794 --count 200 --rate 20 --inboxes 2`                        |
| Docs            | from `docs/`: `npx -y -p node@22 -p mint@latest -- mint validate` and `mint broken-links` (Mintlify needs Node 20.17 to 24) |

`npm run dev` starts Vite for the dashboard only. For the whole app use `wrangler dev` after a build. CI runs the same checks (see [CI and releases](#ci-and-releases)), so run them before you finish.

## Stack

TypeScript 7 (strict, `noUncheckedIndexedAccess`), Biome 2 for lint and format, React 19 with Vite 8, vitest **4.1.12** with `@cloudflare/vitest-plugin`, wrangler 4, Node 22 or newer. Keep vitest on 4.x: vitest 5 breaks the Cloudflare test pool (`node:inspector` cannot load in workerd). Exact version pins are intentional.

## Project map

- `src/shared/constants.ts`: **every** limit, header name, route, close code and timing. Add numbers here, never inline them. `LIMITS`, `LIVE`, `HEADERS`, `ROUTES`, `INBOX_ID`, `ADMIN_TOKEN`.
- `src/shared/contract.ts`: wire types shared by worker, client and CLI: `ERROR_STATUS`, `ApiError`, `EventsPage`, `LiveClientMessage`, `LiveServerMessage`, `HealthResponse`.
- `src/worker/index.ts`: top-level router. `/healthz`, then `/api/*` (`api/routes.ts`), `/i/*` (`api/data-plane.ts` and `ingest/`), `/ws/*` (`live/`), everything else goes to `env.ASSETS`.
- `src/worker/inbox/`: `InboxDurableObject` (one per inbox). Tables `events`, `replays`, `settings`. `events.ts` has `EventStore` with a maintained row counter. `alarm.ts` multiplexes the single alarm between daily cleanup and the WebSocket auth deadline.
- `src/worker/registry/`: `RegistryDurableObject`, one instance named `REGISTRY_NAME`, table `inboxes`. Inboxes report counts to it about every 60 s.
- `src/worker/auth/`: `token.ts` (admin token, setup checks), `inbox-id.ts` (`<22 char id>.<22 char signature>`, HMAC with an HKDF-derived key).
- `src/worker/limits/`: per-inbox rate limit, env-driven quota limits, Cloudflare quota error classification.
- `src/worker/replay/`: replay executor and `ssrf.ts`, the target validator (303-row test table in `tests/node/ssrf.test.ts`).
- `src/worker/errors.ts`: `WeirError`, `errorResponse`, `jsonResponse`, `log`.
- `src/client/`: feature folders under `features/` (`auth`, `events`, `inboxes`, `live`, `replay`, `settings`, `shortcuts`), primitives in `ui/`, pure helpers in `lib/`, tokens in `tokens.css`. Side-effect CSS imports are typed by `assets.d.ts`.
- `cli/`: own `package.json` and lockfile, bundles to one file with esbuild, only `node:*` imports at runtime. Imports shared types from `../src/shared`.
- Tests: `tests/node` (pure code, deploy contract), `tests/worker` (workerd, real Durable Objects), `cli/test` (`node --test` against a mock server in `mock-server.mjs`).
- Docs: `docs/` (Mintlify, `docs/docs.json`), published at https://useweir.cv with `docs/index.mdx` as the landing page. README images live in `docs/images`. Diagrams are Mermaid code blocks (README, `ARCHITECTURE.md`, `docs/explanation/architecture.mdx`); keep them in sync when the design changes and check they render.

## Conventions

- **Errors cross the Durable Object boundary as `WeirError`** (code, message, extras are packed into the message because RPC keeps only `name` and `message`). At the Worker boundary `errorToResponse` turns them into `{ code, message, retryAfter?, resetAt? }` with the status from `ERROR_STATUS`. Never return `{ error }` or invent a code outside `ErrorCode`.

  ```ts
  // inside a Durable Object method
  if (!allowed) throw new WeirError("rate_limited", "Too many requests.", { retryAfter: 12 });
  // inside the Worker
  return errorResponse("not_found", "Inbox not found.");
  ```

- Control-plane calls from the Worker to a Durable Object are **typed RPC** (public methods, `env.INBOX_DO.getByName(id)`). Only streaming ingest and the WebSocket upgrade use `fetch`.
- Ingest never parses the body as JSON, never trusts the path before `verifySignedInboxId` passes, and verifies the signature **before** `getByName`.
- Logging goes through `log()` as one JSON line: route, status, 8 character inbox prefix, error code. Never log bodies, headers, tokens, full inbox ids or error messages that may carry request data.
- Event ids are monotonic in processing order (the Durable Object serialises inserts); clients and the CLI must not rely on sortable ids for catch-up beyond that.
- The inbox event cap trims in batches (up to cap plus about 10%) to save rows written. Do not "fix" it to trim on every insert: that would roughly halve the Free plan's daily event budget.
- Client: one component per file, hooks in `use*.ts`, no `dangerouslySetInnerHTML`, no raw colours outside `tokens.css`, interactive targets at least 24 px, text contrast at least 4.5:1.
- Commit messages: **one line**, `type(scope): imperative summary`, lowercase, at most 72 characters, no body, no trailers. Types: feat, fix, docs, test, refactor, perf, build, ci, chore. The `commit-msg` hook (`scripts/check-commit-msg.mjs`) and a `pre-commit` hook running `npm run check` enforce this. Stage explicit paths; read `git status` before every commit; never `git add -A`.
- Fix bugs test first: write the failing regression test, then the fix. One logical change per commit.

## Testing

- Worker tests use helpers from `tests/worker/helpers.ts`: `api(path, { json })` (authenticated), `createInbox()`, `ingest()` / `ingestId()`, `countEvents()`, `trackRowsWritten()`. Call `reset()` from `cloudflare:test` in `afterEach`.
- The worker test env has `ADMIN_TOKEN` (the `TOKEN` export) and `MAX_EVENTS_PER_INBOX=50`. Burst tests send 120+ requests, so the project sets `testTimeout: 30_000`.
- Client tests are pure-module tests under `tests/node/client-*.test.ts`; there is no DOM test runner. Check UI changes in a real browser.
- New wire behaviour needs a test in `tests/worker`, a type in `contract.ts`, and a line in `docs/reference/http-api.mdx`.
- Never assert a status for a non-worker path such as `/health`: assets answer it with the SPA fallback.

## Recipes

- **Add an API route:** extend `handleApi` in `src/worker/api/routes.ts`, put new request or response types in `contract.ts`, add the Durable Object method and test it in `tests/worker`, update `src/client/lib/api.ts` and `cli/src/api.ts` if either calls it, then `docs/reference/http-api.mdx` and, if endpoints, errors or limits changed, `docs/llms.txt`, which is served at https://useweir.cv/llms.txt in place of the generated one.
- **Add a limit:** constant in `LIMITS`, use it in the worker, mirror it in the client only if the UI shows it, document it in `docs/reference/limits.mdx`.
- **Add a CLI command:** parser entry in `cli/src/args.ts`, handler in `cli/src/commands/`, register in `commands/index.ts`, help text in `help.ts`, test in `cli/test`, entry in `docs/reference/cli.mdx`. Exit codes are a public contract (`cli/src/errors.ts`).
- **Change the wire protocol (WebSocket):** update `LiveServerMessage` and `docs/reference/live-feed-protocol.mdx`, the worker in `src/worker/live/`, `client/features/live/connection.ts` and `cli/src/live.ts` together.
- **Upgrade a dependency:** run `npm run check`, `npm test`, `npm run build`, `npx wrangler deploy --dry-run` and `npm audit --omit=dev`. Record anything you pin back in Learnings.

## Boundaries

- Always: run `npm run check` and the relevant tests before saying something works; update docs in the same change; keep the dashboard under 250 KiB gzipped.
- Ask first: adding any dependency, changing `wrangler.jsonc` bindings or `exports`, changing an error code, an exit code or a close code, changing how inbox ids are signed.
- Never: commit `.dev.vars`, tokens, scratch, plan or research files; add telemetry, analytics, web fonts or CDN assets; log request content; put the admin token in a URL or a CLI flag; push, deploy, publish to npm, tag a release or change secrets without the owner's explicit approval; weaken a lint rule or skip a hook to get a commit through.

## CI and releases

- `ci.yml` runs on every pull request and on pushes to `main`. A `changes` job reads the pull request's file list and skips jobs the change cannot affect: the app job is skipped for docs-only changes, the CLI job runs for `cli/`, `src/shared/` and `ci.yml`, the docs job for `docs/` and `ci.yml`, the workflow lint for `.github/`. Pushes to `main` and manual runs run everything. The `CI passed` job always runs and counts skipped jobs as passed, so it is the one check to require in branch protection.
- The app job runs on Linux with Node 22 and 24 and on Windows with Node 22. The CLI job adds macOS. Only the primary leg runs `npm audit` and the dry-run deploy.
- The `commits` job runs `scripts/check-commit-msg.mjs` on every commit of a pull request, because the local hook can be skipped. Dependabot is exempt; its titles use the `build(deps)` and `ci(deps)` prefixes.
- Actions are pinned to full commit SHAs with the version in a comment. Dependabot proposes updates. Keep `permissions` minimal per job.
- `codeql.yml` and `dependency-review.yml` are not required checks. Dependency review needs the dependency graph, which public repositories have.
- `release.yml` runs only for a tag such as `v1.2.3`. It checks that the tag equals both `package.json` versions, that `CHANGELOG.md` has a `## [1.2.3]` section and that the commit is on `main`. It runs every check, creates a GitHub release from the changelog with the packed CLI and its SHA-256 sums and a build attestation, then publishes `weir-cli` to npm through trusted publishing (OIDC, no token) in the `npm` environment. A prerelease tag publishes to the `next` dist-tag. Nothing deploys the Worker; deploying is the owner's job.
- One-time setup that cannot live in the repository: the first `weir-cli` publish by hand, the trusted publisher on npmjs.com (repository `whoisjayd/weir`, workflow `release.yml`, environment `npm`), a GitHub Environment named `npm` with a required reviewer, and branch protection requiring `CI passed`.

## Free plan budget

100k Worker requests a day, 100k Durable Object requests, 100k rows written, 5M rows read, 10 ms CPU, 5 GB storage. Deletes and every `setAlarm()` count as rows written, so the alarm is only rescheduled when it must change and settings are cached. A steady-state ingest writes one row. Quota errors become `503 quota` by exact message in `src/worker/limits/quota.ts`. Daily limits reset at 00:00 UTC and can linger for 20 to 35 minutes.

## Learnings

- Biome moves a `biome-ignore` comment away from its line when it reflows code; re-check diagnostics after `npm run format`.
- Windows cannot deliver SIGINT to a child process, so the CLI SIGINT test only runs on POSIX; permission-mode tests are skipped on Windows too.
- A close sent from the 5 s WebSocket auth alarm reaches the client at about 15 s, both in `wrangler dev` and deployed. The alarm itself fires on time (seen in `wrangler tail`), a frame sent from it arrives at once, and late auth is ignored. Closes sent while handling a message are immediate.
- Dashboard JSON trees are capped (depth 48, 5000 nodes); beyond that the body shows as raw text. A 120 KB nested array once froze the tab.
- Messages shown by the CLI are stripped of terminal escapes and bidi marks (`sanitize`); keep new output paths going through `Ui`.
- A stored CLI token is bound to the origin it was issued for; a `.weir.json` in a cloned repo must never redirect it.
- The Deploy button failed once with `response missing default_environment.script`; `wrangler deploy` of the same commit worked, `exports` included. Whether the button supports `exports` is still unconfirmed.
