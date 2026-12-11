# weir-cli

The command line client for [Weir](https://github.com/whoisjayd/weir), a self-hosted webhook inbox that runs on the Cloudflare Workers Free plan.

It lists inboxes and events, prints new events as they arrive, and forwards them, in order, to a server on your own machine. It needs Node.js 22 or newer and has no runtime dependencies.

```sh
npm install -g weir-cli
weir login --url <YOUR_WORKER_URL>
weir inboxes
weir forward <INBOX_ID> --to http://localhost:3000/webhooks
```

The token is never a command-line flag. `weir login` reads it from a hidden prompt or from standard input, and a saved token is only ever sent to the address it was issued for.

See the [CLI reference](https://github.com/whoisjayd/weir/blob/main/docs/reference/cli.mdx) for every command, flag and exit code.

Licensed under the [GNU General Public License, version 3 or later](https://www.gnu.org/licenses/gpl-3.0.html).
