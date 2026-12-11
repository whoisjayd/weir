import { LIMITS } from "../../../src/shared/constants.ts";
import type { WebhookEvent, WebhookEventSummary } from "../../../src/shared/contract.ts";
import type { CommandContext } from "../cli.ts";
import { CliError, EXIT, UsageError } from "../errors.ts";
import { eventTarget, localTime } from "../format.ts";
import { probeInbox, runLive } from "../live.ts";
import { sanitize, truncate, visibleLength } from "../output.ts";
import { connect, inboxArg } from "./common.ts";

/**
 * Headers never forwarded. host/content-length/connection/transfer-encoding/cf-* are the contract;
 * the rest are hop-by-hop or rejected by the HTTP client when set by hand.
 */
const DROPPED_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "transfer-encoding",
  "keep-alive",
  "proxy-connection",
  "upgrade",
  "te",
  "trailer",
  "expect",
]);

export function forwardHeaders(headers: Record<string, string>): Headers {
  const out = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (DROPPED_HEADERS.has(lower) || lower.startsWith("cf-")) continue;
    out.set(name, value);
  }
  return out;
}

/** The URL to replay to. With `preserve`, the event's path and query are appended to the target. */
export function targetUrl(
  to: URL,
  event: Pick<WebhookEventSummary, "path" | "query">,
  preserve: boolean,
): string {
  if (!preserve) return to.href;
  const url = new URL(to.href);
  const path = event.path === "/" ? "" : event.path;
  if (path)
    url.pathname = url.pathname.replace(/\/+$/, "") + (path.startsWith("/") ? path : `/${path}`);
  const query = event.query.replace(/^\?/, "");
  if (query) url.search = url.search ? `${url.search}&${query}` : query;
  return url.href;
}

export function parseTarget(raw: unknown): URL {
  if (typeof raw !== "string" || raw === "") {
    throw new UsageError(
      "Missing --to <url>.",
      "Pass the URL to forward to: --to http://localhost:3000/webhooks",
    );
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UsageError(
      `--to is not a valid URL: "${raw}".`,
      "Use a full URL such as http://localhost:3000/webhooks.",
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UsageError(
      `--to must be an http or https URL, got "${url.protocol}".`,
      "Use http:// or https://.",
    );
  }
  if (url.username || url.password) {
    throw new UsageError(
      "--to must not contain credentials.",
      "Remove user:password@ from the URL.",
    );
  }
  return url;
}

function bodyOf(event: WebhookEvent): string | Uint8Array | undefined {
  if (event.method === "GET" || event.method === "HEAD") return undefined;
  if (event.bodyEncoding === "base64") return new Uint8Array(Buffer.from(event.body, "base64"));
  return event.body;
}

function describeFailure(error: unknown): string {
  const e = error as {
    name?: string;
    message?: string;
    cause?: { code?: string; message?: string };
  };
  if (e.name === "TimeoutError") return `timed out after ${LIMITS.replayTimeoutMs / 1000}s`;
  return e.cause?.code ?? e.cause?.message ?? e.message ?? String(error);
}

interface Outcome {
  id: string;
  method: string;
  path: string;
  target: string | null;
  status: number | null;
  durationMs: number;
  error: string | null;
}

export async function forwardCommand(ctx: CommandContext): Promise<void> {
  const { io, ui } = ctx;
  const to = parseTarget(ctx.options.to);
  const preserve = ctx.options["preserve-path"] === true;
  const { client, token, config } = await connect(ctx);
  if (to.origin === new URL(client.baseUrl).origin) {
    throw new UsageError("--to points at the Weir server itself, which would loop forever.");
  }
  const inbox = inboxArg(ctx, config);
  await probeInbox(client, inbox);

  const stop = new AbortController();
  const onAbort = (): void => stop.abort();
  io.signal.addEventListener("abort", onAbort, { once: true });
  let fatal: CliError | undefined;

  const show = (o: Outcome, arrivedAt: number): void => {
    if (ui.json) {
      ui.record(o);
      return;
    }
    if (ui.plain) {
      ui.data(
        [
          o.id,
          o.method,
          o.path,
          o.status === null ? "" : String(o.status),
          String(o.durationMs),
          o.error ?? "",
        ]
          .map(sanitize)
          .join("\t"),
      );
      return;
    }
    const paint =
      o.status === null || o.status >= 400 ? "red" : o.status >= 300 ? "yellow" : "green";
    const result =
      o.status === null
        ? ui.outColor("red", `failed: ${sanitize(o.error ?? "error")}`)
        : ui.outColor(paint, String(o.status));
    const tail = ` -> ${result} ${o.durationMs}ms`;
    const plainTail = ` -> ${o.status === null ? `failed: ${sanitize(o.error ?? "error")}` : o.status} ${o.durationMs}ms`;
    const head = `${ui.outColor("dim", localTime(arrivedAt))} ${sanitize(o.id)} ${sanitize(o.method)} `;
    const room = Math.max(
      8,
      ui.width -
        visibleLength(localTime(arrivedAt)) -
        1 -
        o.id.length -
        1 -
        o.method.length -
        1 -
        visibleLength(plainTail),
    );
    ui.data(`${head}${truncate(sanitize(o.path), room)}${tail}`);
  };

  async function forwardOne(summary: WebhookEventSummary): Promise<void> {
    const started = io.now();
    const outcome: Outcome = {
      id: summary.id,
      method: summary.method,
      path: eventTarget(summary),
      target: null,
      status: null,
      durationMs: 0,
      error: null,
    };
    try {
      const { event } = await client.get<{ event: WebhookEvent }>(
        `/inboxes/${encodeURIComponent(inbox)}/events/${encodeURIComponent(summary.id)}`,
      );
      if (event.truncated) {
        ui.warn(
          `${event.id}: the body was truncated at capture (${event.originalSize} bytes originally); forwarding what was stored.`,
        );
      }
      const url = targetUrl(to, event, preserve);
      outcome.target = url;
      const sent = io.now();
      const response = await io.fetch(url, {
        method: event.method,
        headers: forwardHeaders(event.headers),
        body: bodyOf(event),
        redirect: "manual",
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(LIMITS.replayTimeoutMs)]),
      });
      await response.body?.cancel();
      outcome.status = response.status;
      outcome.durationMs = io.now() - sent;
    } catch (error) {
      if (stop.signal.aborted) return;
      if (error instanceof CliError && error.exit === EXIT.auth) {
        // The token stopped working: continuing would only repeat the failure.
        fatal = error;
        stop.abort();
        return;
      }
      outcome.error = error instanceof CliError ? error.message : describeFailure(error);
      outcome.durationMs = io.now() - started;
    }
    show(outcome, summary.arrivedAt);
  }

  // One at a time keeps the target seeing events in arrival order.
  let chain: Promise<void> = Promise.resolve();
  try {
    await runLive({ ...io, signal: stop.signal }, client, token, inbox, {
      onReady: (first) => {
        if (first) ui.info(`Forwarding ${inbox} to ${to.href}. Press Ctrl+C to stop.`);
      },
      onEvent: (event) => {
        chain = chain.then(() => forwardOne(event));
      },
      onCleared: () => ui.info("Inbox cleared."),
      onStatus: (message) => ui.info(message),
    });
  } finally {
    io.signal.removeEventListener("abort", onAbort);
    stop.abort();
    await chain;
  }
  if (fatal) throw fatal;
}
