import type { CommandName } from "./args.ts";
import { VERSION } from "./version.ts";

const GLOBAL_OPTIONS = `Global options:
      --url <url>     Server URL (overrides WEIR_URL and config files)
      --json          Machine-readable output: JSON, or one JSON object per line when streaming
      --plain         Stable tab-separated lines, no colour or decoration
      --no-color      Disable colour (also: NO_COLOR, TERM=dumb; FORCE_COLOR forces it on)
  -q, --quiet         Only print data and errors
  -v, --verbose       Log requests (method, path, status, ms) to stderr; repeat for more
  -h, --help          Show help
  -V, --version       Show the version`;

const EXIT_CODES = `Exit codes:
    0  success
    1  unexpected error
    2  usage error (bad command, flag or value)
    3  auth or config error (401, missing URL or token)
    4  server or network error (5xx, quota, DNS, connection refused)
    5  not found or gone (404, 410, deleted inbox)
    6  rate limited (429)
  130  interrupted (Ctrl+C)`;

const CONFIG = `Configuration (highest priority first):
  1. flags                      --url
  2. environment                WEIR_URL, WEIR_TOKEN
  3. project file               .weir.json found by walking up from the current directory.
                                Holds only {"url": "...", "inbox": "..."}; a token there is
                                ignored with a warning.
  4. user config file           written by \`weir login\`:
                                  Windows  %APPDATA%\\weir\\config.json
                                  other    $XDG_CONFIG_HOME/weir/config.json or
                                           ~/.config/weir/config.json
                                On POSIX it is created with mode 0600. On Windows the file
                                relies on the permissions of your per-user profile folder.

The admin token is never accepted as a flag.`;

export const TOP_HELP = `weir ${VERSION} - command line client for your Weir webhook inbox

Usage:
  weir <command> [options]

Commands:
  login               Save the server URL and admin token (verified before saving)
  inboxes             List inboxes
  events <inbox>      List recent events of an inbox
  tail <inbox>        Stream events live
  forward <inbox>     Replay live events to a URL, such as your local dev server

${GLOBAL_OPTIONS}

${EXIT_CODES}

${CONFIG}

Examples:
  echo "$WEIR_ADMIN_TOKEN" | weir login --url https://weir.example.workers.dev
  weir inboxes
  weir tail <inbox> --json | jq .event.path
  weir forward <inbox> --to http://localhost:3000/webhooks

Run \`weir <command> --help\` for details.`;

const COMMAND_HELP: Record<CommandName, string> = {
  login: `Usage: weir login [--url <url>]

Saves the server URL and admin token to the user config file after checking them
against the server. Running it again replaces the stored values.

The token is read from a hidden prompt when stdin is a terminal, otherwise from
stdin (first line). It is never accepted as a flag and never printed.
The URL comes from --url, WEIR_URL, a config file, or a prompt.

Examples:
  weir login
  echo "$TOKEN" | weir login --url https://weir.example.workers.dev

${CONFIG}

${GLOBAL_OPTIONS}`,

  inboxes: `Usage: weir inboxes

Lists your inboxes with their ids, event counts and last activity.
Data goes to stdout; --json prints the API response, --plain prints
id, name, createdAt (ISO), lastEventAt (ISO or empty), approxCount per line.

Examples:
  weir inboxes
  weir inboxes --plain | cut -f1

${GLOBAL_OPTIONS}`,

  events: `Usage: weir events [<inbox>] [--limit <n>] [--before <cursor>]

Lists recent events of an inbox, newest first. <inbox> defaults to the "inbox"
of .weir.json. When more events exist, the cursor for the next page is printed
to stderr (--json: the "nextCursor" field).

Options:
      --limit <n>        Page size (1-200)
      --before <cursor>  Continue after a previous page

--plain columns: id, arrivedAt (ISO), method, path, contentType, originalSize, truncated

Examples:
  weir events <inbox>
  weir events <inbox> --limit 5 --json
  weir events <inbox> --before <cursor> --plain

${GLOBAL_OPTIONS}`,

  tail: `Usage: weir tail [<inbox>]

Streams new events as they arrive over a WebSocket, one line per event. On
connection loss it reconnects with exponential backoff (1 s to 30 s) and
recovers events it missed, in order and without duplicates. Press Ctrl+C to stop.

--json prints each server message ({"type":"event","event":...}, {"type":"cleared"})
as one line. --plain columns are the same as for \`weir events\`.

Examples:
  weir tail <inbox>
  weir tail <inbox> --json | jq -r .event.path

${GLOBAL_OPTIONS}`,

  forward: `Usage: weir forward [<inbox>] --to <url> [--preserve-path]

Streams live events and replays each one to <url> with its original method,
body and headers, except host, content-length, connection, transfer-encoding
and cf-*. Redirects are never followed and each request times out after 10 s.
One line per event: id, method, path, target status, duration. A failing
target is reported and the stream continues. <url> may be localhost; only
http and https are accepted.

Options:
      --to <url>        Target URL (required)
      --preserve-path   Append the original path and query to the target URL

--plain columns: id, method, path, status (empty on error), durationMs, error

Examples:
  weir forward <inbox> --to http://localhost:3000/webhooks
  weir forward <inbox> --to http://localhost:3000 --preserve-path

${GLOBAL_OPTIONS}`,
};

export function commandHelp(command: CommandName | undefined): string {
  return command ? COMMAND_HELP[command] : TOP_HELP;
}
