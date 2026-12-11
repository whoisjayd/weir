import { ROUTES } from "../../src/shared/constants.ts";
import type { ApiError } from "../../src/shared/contract.ts";
import { CliError, EXIT, type ExitCode, InterruptedError } from "./errors.ts";
import type { Io } from "./io.ts";
import type { Ui } from "./output.ts";
import { VERSION } from "./version.ts";

export const REQUEST_TIMEOUT_MS = 30_000;
/** A Weir API page is far smaller than this; anything bigger is not a Weir server. */
export const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

/** Reads a response body as JSON, refusing to buffer more than `max` bytes. */
export async function readJsonCapped(
  response: Response,
  max = MAX_RESPONSE_BYTES,
): Promise<unknown> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) throw new RangeError("response too large");
  if (!response.body) return JSON.parse(await response.text());
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw new RangeError("response too large");
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function formatLocalTime(epochMs: number): string {
  return new Date(epochMs).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export function exitForStatus(status: number): ExitCode {
  if (status === 401 || status === 403) return EXIT.auth;
  if (status === 404 || status === 410) return EXIT.notFound;
  if (status === 429) return EXIT.rateLimited;
  if (status >= 500) return EXIT.server;
  return EXIT.unexpected;
}

type ErrorBody = Partial<ApiError> & { error?: string };

/** Builds a user-facing error from a non-2xx API response. Fix first, then the server's detail. */
export function errorFromResponse(status: number, body: unknown, urlForHint: string): CliError {
  const parsed: ErrorBody = typeof body === "object" && body !== null ? (body as ErrorBody) : {};
  const code = parsed.code ?? parsed.error ?? `http_${status}`;
  const detail = `${parsed.message ?? `The server answered HTTP ${status}.`} (${code})`;
  const exit = exitForStatus(status);

  let fix: string;
  if (status === 401 || status === 403) {
    fix = "Run `weir login` to store a valid admin token, or fix WEIR_TOKEN.";
  } else if (status === 404 || status === 410) {
    fix = "Check the inbox id with `weir inboxes`.";
  } else if (status === 429) {
    fix =
      parsed.retryAfter === undefined
        ? "Slow down and retry shortly."
        : `Wait ${parsed.retryAfter}s, then retry.`;
  } else if (code === "quota") {
    fix =
      parsed.resetAt === undefined
        ? "The daily Cloudflare free-plan quota is used up. Try again after 00:00 UTC."
        : `The daily Cloudflare free-plan quota is used up. It resets at ${formatLocalTime(parsed.resetAt)}.`;
  } else if (code === "setup_required") {
    fix = "Finish the server setup: set a strong ADMIN_TOKEN secret on the Worker.";
  } else if (status >= 500) {
    fix = "The server had a problem. Retry shortly; check `wrangler tail` if it persists.";
  } else {
    fix = `Check the request and the server URL (${urlForHint}).`;
  }
  return new CliError(exit, detail, { fix });
}

export function networkError(error: unknown, url: string): CliError {
  const cause = (
    error as { cause?: { code?: string; message?: string; errors?: { code?: string }[] } }
  ).cause;
  const code = cause?.code ?? cause?.errors?.[0]?.code;
  const detail = [code, cause?.message ?? (error as Error).message].filter(Boolean).join(": ");
  return new CliError(EXIT.server, `Cannot reach ${url} (${detail}).`, {
    fix: "Check the server URL and your network connection, or fix it with `weir login --url <url>`.",
    cause: error,
  });
}

export interface ApiClientOptions {
  url: string;
  token: string;
}

/** Minimal authenticated JSON client for the Weir API. The token only ever leaves in the header. */
export class ApiClient {
  constructor(
    private readonly io: Io,
    private readonly ui: Pick<Ui, "debug">,
    private readonly options: ApiClientOptions,
  ) {}

  get baseUrl(): string {
    return this.options.url;
  }

  async get<T>(path: string, query: Record<string, string | undefined> = {}): Promise<T> {
    return this.request<T>(path, query, undefined);
  }

  /** `token` overrides the configured one: `weir login` verifies a token before saving it. */
  async request<T>(
    path: string,
    query: Record<string, string | undefined>,
    token: string | undefined,
  ): Promise<T> {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) search.set(key, value);
    }
    const suffix = search.size > 0 ? `?${search}` : "";
    const route = `${ROUTES.apiPrefix}${path}${suffix}`;
    const url = `${this.options.url}${route}`;
    const started = this.io.now();

    let response: Response;
    try {
      response = await this.io.fetch(url, {
        method: "GET",
        redirect: "manual",
        headers: {
          authorization: `Bearer ${token ?? this.options.token}`,
          accept: "application/json",
          "user-agent": `weir-cli/${VERSION}`,
        },
        signal: AbortSignal.any([this.io.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
    } catch (error) {
      if (this.io.signal.aborted) throw new InterruptedError();
      if ((error as Error).name === "TimeoutError") {
        throw new CliError(
          EXIT.server,
          `The server did not answer within ${REQUEST_TIMEOUT_MS / 1000}s.`,
          {
            fix: "Retry, and check the server URL.",
          },
        );
      }
      this.ui.debug(`GET ${route} failed ${this.io.now() - started}ms`);
      throw networkError(error, this.options.url);
    }

    this.ui.debug(`GET ${route} ${response.status} ${this.io.now() - started}ms`);

    if (response.status >= 300 && response.status < 400) {
      throw new CliError(
        EXIT.auth,
        `The server redirected to ${response.headers.get("location") ?? "another URL"}.`,
        { fix: "Use the final URL (for example https instead of http) with `weir login --url`." },
      );
    }

    let body: unknown;
    try {
      body = await readJsonCapped(response);
    } catch {
      if (!response.ok) throw errorFromResponse(response.status, undefined, this.options.url);
      throw new CliError(
        EXIT.auth,
        "The response was not JSON or was over 8 MB, so this does not look like a Weir server.",
        {
          fix: `Check the server URL (${this.options.url}).`,
        },
      );
    }
    if (!response.ok) throw errorFromResponse(response.status, body, this.options.url);
    return body as T;
  }
}
