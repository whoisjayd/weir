import { LIMITS, LIVE, ROUTES } from "../../src/shared/constants.ts";
import type {
  EventsPage,
  LiveServerMessage,
  WebhookEventSummary,
} from "../../src/shared/contract.ts";
import type { ApiClient } from "./api.ts";
import { CliError, EXIT } from "./errors.ts";
import type { Io } from "./io.ts";

/** Application ping every 25 s; a socket silent for three intervals is declared dead. */
export const PING_INTERVAL_MS = LIVE.pingIntervalMs;
export const DEAD_AFTER_MS = LIVE.deadAfterMs;
const READY_TIMEOUT_MS = LIVE.authWindowMs * 2;
const MAX_CATCHUP_PAGES = 10;
const SEEN_LIMIT = 10_000;

export interface LiveHandlers {
  /** `first` is true for the initial connection, false after a reconnect. */
  onReady(first: boolean): void;
  onEvent(event: WebhookEventSummary): void;
  onCleared(): void;
  /** Human-readable connection status (disconnects, recoveries). */
  onStatus(message: string): void;
}

/** Exponential backoff from LIVE.reconnect.minMs to maxMs, plus up to 25% jitter (never above max). */
export function backoffDelay(attempt: number, random: () => number): number {
  const base = Math.min(LIVE.reconnect.maxMs, LIVE.reconnect.minMs * 2 ** Math.min(attempt, 16));
  return Math.min(LIVE.reconnect.maxMs, Math.round(base * (1 + 0.25 * random())));
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

export function liveUrl(baseUrl: string, inbox: string): string {
  return `${baseUrl.replace(/^http/, "ws")}${ROUTES.wsPrefix}/${encodeURIComponent(inbox)}`;
}

/**
 * Checks the inbox exists and the token works before opening a socket, so a typo fails fast with
 * the right exit code instead of retrying forever.
 */
export async function probeInbox(client: ApiClient, inbox: string): Promise<void> {
  await client.get(`/inboxes/${encodeURIComponent(inbox)}/events`, { limit: "1" });
}

function closeError(code: number): CliError | undefined {
  switch (code) {
    case LIVE.closeCode.unauthorized:
      return new CliError(EXIT.auth, "The server rejected the admin token on the live feed.", {
        fix: "Run `weir login` to store a valid admin token.",
      });
    case LIVE.closeCode.deleted:
      return new CliError(EXIT.notFound, "This inbox was deleted.", {
        fix: "List the current inboxes with `weir inboxes`.",
      });
    case LIVE.closeCode.badRequest:
      return new CliError(EXIT.unexpected, "The server rejected the live feed request (4400).", {
        fix: "This points to a mismatch between weir and the server. Update both and report it if it persists.",
      });
    default:
      return undefined;
  }
}

/**
 * Streams live events until the signal aborts or a fatal condition occurs (thrown as CliError).
 * Reconnects with backoff. After a reconnect it lists events newer than the last one seen and
 * emits the missed ones in order, de-duplicated against what the socket delivers.
 */
export async function runLive(
  io: Io,
  client: ApiClient,
  token: string,
  inbox: string,
  handlers: LiveHandlers,
): Promise<void> {
  const wsUrl = liveUrl(client.baseUrl, inbox);
  const seen = new Set<string>();
  /** Server time of the newest event seen; before any, the client clock at the first ready. */
  let lastArrivedAt = 0;
  let baselineAt = 0;
  let everReady = false;
  let attempt = 0;

  const emit = (event: WebhookEventSummary): void => {
    if (seen.has(event.id)) return;
    seen.add(event.id);
    if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value as string);
    lastArrivedAt = Math.max(lastArrivedAt, event.arrivedAt);
    handlers.onEvent(event);
  };

  async function catchUp(): Promise<void> {
    const missed: WebhookEventSummary[] = [];
    let before: string | undefined;
    let reachedKnown = false;
    for (let page = 0; page < MAX_CATCHUP_PAGES && !reachedKnown; page++) {
      const res = await client.get<EventsPage>(`/inboxes/${encodeURIComponent(inbox)}/events`, {
        limit: String(LIMITS.pageSizeMax),
        before,
      });
      for (const event of res.events) {
        if (seen.has(event.id) || event.arrivedAt < (lastArrivedAt || baselineAt)) {
          reachedKnown = true;
          break;
        }
        missed.push(event);
      }
      if (!res.nextCursor) reachedKnown = true;
      before = res.nextCursor ?? undefined;
    }
    // The list is newest first; the stable sort keeps the server order for equal timestamps.
    missed.reverse();
    missed.sort((a, b) => a.arrivedAt - b.arrivedAt);
    for (const event of missed) emit(event);
    if (!reachedKnown) {
      handlers.onStatus("More than 2000 events arrived while disconnected; some may be missing.");
    } else if (missed.length > 0) {
      handlers.onStatus(
        `Recovered ${missed.length} event${missed.length === 1 ? "" : "s"} missed while disconnected.`,
      );
    }
  }

  /** One connection. Resolves with the close code (1006 when unknown); rejects on fatal errors. */
  function session(): Promise<number> {
    return new Promise<number>((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new io.WebSocket(wsUrl);
      } catch {
        resolve(1006);
        return;
      }
      let finished = false;
      let lastMessageAt = io.now();
      let queue: LiveServerMessage[] | null = null;
      let readyTimer: NodeJS.Timeout | undefined;
      let pingTimer: NodeJS.Timeout | undefined;

      const finish = (code: number, error?: unknown): void => {
        if (finished) return;
        finished = true;
        clearTimeout(readyTimer);
        clearInterval(pingTimer);
        io.signal.removeEventListener("abort", onAbort);
        try {
          ws.close(1000);
        } catch {
          // already closed
        }
        if (error) reject(error);
        else resolve(code);
      };
      const onAbort = (): void => finish(1000);
      io.signal.addEventListener("abort", onAbort, { once: true });

      const dispatch = (msg: LiveServerMessage): void => {
        if (msg.type === "event") emit(msg.event);
        else if (msg.type === "cleared") handlers.onCleared();
      };

      readyTimer = setTimeout(() => finish(1006), READY_TIMEOUT_MS); // never became ready

      ws.addEventListener("open", () => {
        ws.send(JSON.stringify({ type: "auth", token }));
      });

      ws.addEventListener("message", (message) => {
        if (finished) return;
        lastMessageAt = io.now();
        if (typeof message.data !== "string" || message.data === LIVE.pongMessage) return;
        let msg: LiveServerMessage;
        try {
          msg = JSON.parse(message.data) as LiveServerMessage;
        } catch {
          return;
        }
        if (msg.type === "ready") {
          clearTimeout(readyTimer);
          pingTimer = setInterval(() => {
            if (io.now() - lastMessageAt > DEAD_AFTER_MS) {
              finish(1006);
              return;
            }
            try {
              ws.send(LIVE.pingMessage);
            } catch {
              // the close event will follow
            }
          }, PING_INTERVAL_MS);
          if (!everReady) {
            everReady = true;
            baselineAt = io.now();
            attempt = 0;
            handlers.onReady(true);
            return;
          }
          queue = [];
          handlers.onStatus("Reconnected.");
          catchUp().then(
            () => {
              if (finished) return;
              const pending = queue ?? [];
              queue = null;
              for (const m of pending) dispatch(m);
              attempt = 0;
              handlers.onReady(false);
            },
            (error: unknown) => {
              if (
                error instanceof CliError &&
                (error.exit === EXIT.auth || error.exit === EXIT.notFound)
              ) {
                finish(1006, error);
              } else {
                handlers.onStatus(`Could not recover missed events: ${(error as Error).message}`);
                finish(1006);
              }
            },
          );
          return;
        }
        if (queue) queue.push(msg);
        else dispatch(msg);
      });

      ws.addEventListener("close", (event) => finish(event.code));
      ws.addEventListener("error", () => {
        // A close event always follows; the code decides what happens next.
      });
    });
  }

  while (!io.signal.aborted) {
    const code = await session();
    if (io.signal.aborted) return;
    const fatal = closeError(code);
    if (fatal) throw fatal;
    const delay = backoffDelay(attempt++, io.random);
    handlers.onStatus(
      `Disconnected${code === 1006 ? "" : ` (code ${code})`}. Reconnecting in ${(delay / 1000).toFixed(1)}s...`,
    );
    await sleep(delay, io.signal);
  }
}
