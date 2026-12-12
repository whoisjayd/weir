<div align="center">

<img src="docs/images/logo.svg" alt="Weir logo" width="80" height="80">

<h1>Weir</h1>

**Your own webhook inbox, in your own Cloudflare account.**

See every request your webhooks send, replay it, and forward it to your laptop.<br>
No server to run, and it fits the Cloudflare Free plan.

<a href="https://deploy.workers.cloudflare.com/?url=https://github.com/whoisjayd/weir"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare" height="36"></a>

<a href="https://useweir.cv/quickstart"><b>Quickstart</b></a> &nbsp;·&nbsp; <a href="https://useweir.cv"><b>Documentation</b></a> &nbsp;·&nbsp; <a href="https://useweir.cv/reference/http-api"><b>API</b></a> &nbsp;·&nbsp; <a href="https://useweir.cv/reference/cli"><b>CLI</b></a>

<a href="https://github.com/whoisjayd/weir/actions/workflows/ci.yml"><img src="https://github.com/whoisjayd/weir/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
<a href="https://www.npmjs.com/package/weir-cli"><img src="https://img.shields.io/npm/v/weir-cli?style=flat-square&label=weir-cli&color=0f766e" alt="weir-cli on npm"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--or--later-0f766e?style=flat-square" alt="License: GPL-3.0-or-later"></a>

<img src="docs/images/demo.gif" alt="Weir product demo: create an inbox, watch Stripe, GitHub and order webhooks arrive live, read the JSON body, reveal a masked signature header, then forward the requests to localhost with the weir CLI." width="720">

</div>

## Features

A webhook fails and you need to know what was really sent. You can paste your payloads into someone else's website, or keep a tunnel and a server running on your own. Weir is the third option: a private inbox that you deploy once, that stays online, and that only you can read.

| Feature              | What it does                                                               |
| -------------------- | -------------------------------------------------------------------------- |
| **Live inbox**       | Method, path, query, headers and body of every request, as it lands        |
| **Replay**           | Send a stored request again while you fix your handler                     |
| **Local forwarding** | Deliver live webhooks to the server on your machine                        |
| **Custom responses** | Choose the status and body each sender gets back                           |
| **Masked secrets**   | Signatures, tokens and cookies stay hidden on screen until you reveal them |

## Quick start

**1. Deploy.** Press the button above and set `ADMIN_TOKEN` to a random string of 24 characters or more (`openssl rand -hex 24`). Prefer the terminal? [Deploy by hand](https://useweir.cv/guides/deploy).

**2. Create an inbox.** Open your Worker, sign in with the token, create an inbox and copy its URL.

**3. Send it something.**

```sh
curl -X POST "<INBOX_URL>/orders" -H "content-type: application/json" -d '{"id":42}'
```

It appears in the dashboard at once. Now give the same URL to GitHub, Stripe or your own app.

## Command line

The CLI delivers live webhooks to the server on your machine, in order.

```sh
npm install -g weir-cli
weir login --url <YOUR_WORKER_URL>
weir forward <INBOX_ID> --to http://localhost:3000/webhooks
```

`weir tail` watches an inbox in the terminal, and `--json` on any command makes it scriptable. See the [CLI reference](https://useweir.cv/reference/cli).

## How Weir compares

|                     | **Weir**                                   | webhook.site                                            | Hookdeck Inspect                       | webhook-tester                                |
| ------------------- | ------------------------------------------ | ------------------------------------------------------- | -------------------------------------- | --------------------------------------------- |
| **Runs on**         | Your Cloudflare account                    | Their cloud                                             | Their cloud                            | Your machine or server                        |
| **Accounts**        | None, one admin token                      | None for free URLs                                      | None to start                          | None                                          |
| **Free history**    | 1 to 30 days, up to 2,000 events per inbox | Free URLs expire after 7 days, about 50 to 100 requests | 3 days, 10,000 events a month          | In memory by default, Redis or files optional |
| **Custom response** | Yes                                        | Editable default response, workflows are paid           | No                                     | Yes                                           |
| **Cost**            | $0 on the Cloudflare Free plan             | Free tier, paid plans from $9 a month                   | Free tier, paid plans from $39 a month | $0, you host it                               |

<sub>Compared in December 2026 using each project's own documentation.</sub>

Weir is for developing and debugging. It does not retry or queue deliveries, so for production event routing use a service built for that.

## Documentation

[Quickstart](https://useweir.cv/quickstart) &nbsp;·&nbsp; [Custom responses](https://useweir.cv/guides/custom-response) &nbsp;·&nbsp; [HTTP API](https://useweir.cv/reference/http-api) &nbsp;·&nbsp; [CLI](https://useweir.cv/reference/cli) &nbsp;·&nbsp; [Update your copy](https://useweir.cv/guides/update-your-copy) &nbsp;·&nbsp; [Troubleshooting](https://useweir.cv/troubleshooting) &nbsp;·&nbsp; [FAQ](https://useweir.cv/faq)

## Contributing

Pull requests are welcome, and [CONTRIBUTING.md](CONTRIBUTING.md) covers setup and checks. Report security problems through [SECURITY.md](SECURITY.md).

## License

[GPL-3.0-or-later](LICENSE) © Jaydeep Solanki
