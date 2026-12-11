import type { ApiError, ErrorCode, SetupRequiredError } from "../../shared/contract";

/** Error raised for any non-2xx API answer, or `network` when no answer arrived. */
export class ApiRequestError extends Error {
  readonly code: ErrorCode | "network";
  readonly status: number;
  readonly retryAfter?: number;
  readonly resetAt?: number;
  readonly reason?: SetupRequiredError["reason"];

  constructor(init: {
    code: ErrorCode | "network";
    status: number;
    message: string;
    retryAfter?: number;
    resetAt?: number;
    reason?: SetupRequiredError["reason"];
  }) {
    super(init.message);
    this.name = "ApiRequestError";
    this.code = init.code;
    this.status = init.status;
    this.retryAfter = init.retryAfter;
    this.resetAt = init.resetAt;
    this.reason = init.reason;
  }
}

export function isApiError(error: unknown, code?: ErrorCode | "network"): error is ApiRequestError {
  return error instanceof ApiRequestError && (code === undefined || error.code === code);
}

const KNOWN: ReadonlySet<string> = new Set([
  "unauthorized",
  "setup_required",
  "not_found",
  "gone",
  "rate_limited",
  "invalid_request",
  "invalid_target",
  "quota",
  "limit_reached",
  "upgrade_required",
  "internal_error",
]);

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Maps a parsed `{code,message,...}` body (or garbage) and HTTP status to a typed error. */
export function toApiError(status: number, body: unknown, retryHeader: string | null) {
  const payload = (typeof body === "object" && body !== null ? body : {}) as Partial<ApiError> & {
    reason?: SetupRequiredError["reason"];
  };
  const code = typeof payload.code === "string" && KNOWN.has(payload.code) ? payload.code : null;
  const header = retryHeader ? Number.parseInt(retryHeader, 10) : Number.NaN;
  return new ApiRequestError({
    code: code ?? "internal_error",
    status,
    message:
      typeof payload.message === "string" && payload.message
        ? payload.message
        : `The server answered with status ${status} and no details.`,
    retryAfter: asNumber(payload.retryAfter) ?? (Number.isFinite(header) ? header : undefined),
    resetAt: asNumber(payload.resetAt),
    reason: payload.reason,
  });
}

export function networkError(): ApiRequestError {
  return new ApiRequestError({
    code: "network",
    status: 0,
    message: "Could not reach the server. Check your connection and try again.",
  });
}

/** Plain-language text for an error, for use under a form or in a banner. */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiRequestError)) return "Something unexpected went wrong. Try again.";
  if (error.code === "rate_limited" && error.retryAfter) {
    return `Too many requests. Try again in ${error.retryAfter} seconds.`;
  }
  return error.message;
}
