# Security policy

## Report a vulnerability

Report vulnerabilities privately through GitHub:
[Report a vulnerability](https://github.com/whoisjayd/weir/security/advisories/new).

Do not open a public issue or pull request for a security problem.

Include:

- What the problem is and which part of Weir it affects (dashboard, ingest, API, live feed, replay, CLI).
- Steps to reproduce, or a proof of concept.
- The impact as you see it.
- The Weir version or commit.

Do not send your real admin token, real inbox URLs or real webhook payloads.

## What to expect

Weir is maintained by one person in spare time. I aim to acknowledge a report within a week and to
tell you what I plan to do about it soon after. I cannot promise fixed response times. I will credit
you in the release notes if you want that.

## Supported versions

Only the latest release and the `main` branch receive security fixes.

## Scope

In scope: the Worker, the dashboard, the `weir` CLI and the deploy configuration in this repository.

Out of scope: problems in Cloudflare itself, in your own Cloudflare account settings, or in the
services you replay events to. Weir cannot detect DNS rebinding for replay targets. This is a
documented limit, see the security model page in `docs/`.
