import { type ApiError, ERROR_STATUS, type ErrorCode } from "../shared/contract";
import { isQuotaError, nextQuotaReset } from "./limits/quota";

type ErrorExtras = Pick<ApiError, "retryAfter" | "resetAt"> & { reason?: string };

/**
 * Durable Object RPC only preserves `name` and `message` of a thrown error, so the typed
 * payload travels inside the message and is decoded again at the Worker boundary.
 */
const WIRE_PREFIX = "weir-error:";

export class WeirError extends Error {
  constructor(code: ErrorCode, message: string, extras: ErrorExtras = {}) {
    super(WIRE_PREFIX + JSON.stringify({ code, message, ...extras }));
    this.name = "WeirError";
  }
}

export function jsonResponse(
  data: unknown,
  status: number = 200,
  extraHeaders?: HeadersInit,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorResponse(
  code: ErrorCode,
  message: string,
  extras: ErrorExtras = {},
  headers?: HeadersInit,
): Response {
  const out = new Headers(headers);
  if (extras.retryAfter !== undefined) out.set("retry-after", String(extras.retryAfter));
  const body: ApiError & { reason?: string } = { code, message, ...extras };
  return jsonResponse(body, ERROR_STATUS[code], out);
}

function decodeWeirError(
  err: unknown,
): ({ code: ErrorCode; message: string } & ErrorExtras) | null {
  const message = err instanceof Error ? err.message : "";
  const at = message.indexOf(WIRE_PREFIX);
  if (at === -1) return null;
  try {
    const parsed = JSON.parse(message.slice(at + WIRE_PREFIX.length)) as {
      code: ErrorCode;
      message: string;
    } & ErrorExtras;
    return parsed.code in ERROR_STATUS ? parsed : null;
  } catch {
    return null;
  }
}

/** The public response for a typed error, or null when `err` is not one of ours. */
export function weirErrorResponse(err: unknown): Response | null {
  const decoded = decodeWeirError(err);
  if (!decoded) return null;
  const { code, message, ...extras } = decoded;
  return errorResponse(code, message, extras);
}

/** Turns anything thrown below the Worker boundary into the public error response. */
export function errorToResponse(err: unknown): { response: Response; code: ErrorCode } {
  const typed = decodeWeirError(err);
  if (typed) {
    const { code, message, ...extras } = typed;
    return { response: errorResponse(code, message, extras), code };
  }
  if (isQuotaError(err)) {
    return {
      response: errorResponse(
        "quota",
        "The Cloudflare Free plan daily quota is used up. It resets at 00:00 UTC.",
        nextQuotaReset(),
      ),
      code: "quota",
    };
  }
  return {
    response: errorResponse("internal_error", "Something went wrong. Please try again."),
    code: "internal_error",
  };
}

interface LogFields {
  route: string;
  status?: number;
  /** First characters of the inbox id; never the full id, a path, a header or a body. */
  inbox?: string;
  code?: string;
  /** WebSocket close code sent to a live client. */
  closeCode?: number;
  /** Constructor name of an unexpected error; its message is never logged. */
  error?: string;
}

/**
 * One JSON line per event, for `wrangler tail` and Workers Logs. Callers pass ids, statuses,
 * route names and error classes only: request content and credentials never reach the logs.
 */
export function log(level: "info" | "warn" | "error", fields: LogFields): void {
  const line = JSON.stringify({ app: "weir", level, ...fields });
  if (level === "info") console.log(line);
  else console[level](line);
}
