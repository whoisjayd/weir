# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-11

First release.

### Added

- Public inboxes that accept any method, sub-path and query string, with up to 20 inboxes.
- Signed inbox URLs: the id carries an HMAC signature derived from the admin token, checked before any storage is touched.
- Live feed over WebSocket with automatic reconnect.
- Event inspector: JSON tree, raw body, masked sensitive headers, query table, copy as cURL and download.
- Filters by method, path and text.
- Replay of any event to an http or https URL, with SSRF protections and a 10 second timeout.
- Per-inbox custom response: status 200 to 599, content type and a body up to 4 KB.
- Retention by age (`RETENTION_DAYS`, 1 to 30, default 7) and by count (`MAX_EVENTS_PER_INBOX`, 50 to 2000, default 500), plus clear-all.
- Single admin token, no accounts. Setup checks return `setup_required` until the token is valid.
- Rate limits: 120 requests per minute per inbox for ingest, 10 per minute per inbox for replay.
- Clear `quota` errors and a dashboard banner when a Cloudflare Free plan limit is reached.
- `weir` CLI: `login`, `inboxes`, `events`, `tail` and `forward` (to localhost).
- Deploy to Cloudflare button and manual deploy path. Durable Objects are declared with the declarative `exports` field.
- Keyboard shortcuts in the dashboard: `j` and `k` to move between events, `c` to copy as cURL, `r` to replay, `/` to filter, `?` for the list and `Esc` to close.
- Dark and light themes and a layout that works on a phone. An axe scan finds no violations on the main screens.
- `weir forward` keeps events in order, supports `--preserve-path`, and refuses a target that points back at your Weir. `weir login` also reads `WEIR_TOKEN` when nothing is piped in. Every command accepts `--json`.
- `weir-cli` is packaged for npm, with a README and its own license file.
- Documentation site in `docs/`, `ARCHITECTURE.md` with request sequences, the data model and the numbered invariants, and `AGENTS.md` for coding agents.
- Continuous integration on Linux, Windows and macOS with Node 22 and 24, run only for the files a change touches. It also runs a docs check, workflow lint, CodeQL, dependency review and a check of every commit message.
- A tagged release workflow that verifies the version and this changelog, attaches the packed CLI with a build attestation, and publishes `weir-cli` to npm through trusted publishing.
- No telemetry, analytics, web fonts, CDNs or other third-party assets. The only outside requests are replays to URLs you choose.

### Security

- A saved CLI token is only ever sent to the address it was issued for, so a `.weir.json` in a cloned repository cannot redirect it.
- The CLI strips terminal escape sequences and bidirectional text marks from text that comes from the server, caps API responses at 8 MB and validates the shape of list responses.
- The dashboard shows very deep or very large JSON as raw text instead of a tree, so a hostile payload cannot freeze the tab.
- The inbox event cap trims in batches, so an inbox can briefly hold up to 10% more than the cap. This keeps a normal request to one row written on the Free plan.

### License

- Weir is licensed under the GNU General Public License, version 3 or later.

[0.1.0]: https://github.com/whoisjayd/weir/releases/tag/v0.1.0
