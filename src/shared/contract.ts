export interface InboxSummary {
  id: string;
  name: string;
  createdAt: number;
  lastEventAt: number | null;
  approxCount: number;
}

export interface InboxResponseConfig {
  status: number;
  contentType: string;
  /** null means default Weir JSON ack; string means explicit response body (<= 4 KB). */
  body: string | null;
}

export interface InboxDetail {
  id: string;
  name: string;
  createdAt: number;
  deleted: boolean;
  response: InboxResponseConfig;
  retentionDays: number;
  maxEventsPerInbox: number;
}

export interface WebhookEventSummary {
  id: string;
  arrivedAt: number;
  method: string;
  path: string;
  query: string;
  contentType: string | null;
  originalSize: number;
  truncated: boolean;
}

export interface WebhookEvent extends WebhookEventSummary {
  headers: Record<string, string>;
  body: string;
  bodyEncoding: "text" | "base64";
}

export interface ReplayRecord {
  id: string;
  eventId: string;
  targetUrl: string;
  status: number | null;
  durationMs: number;
  responseSnippet: string;
  error: string | null;
  createdAt: number;
}

export interface QuotaLimits {
  maxInboxes: number;
  retentionDays: number;
  maxEventsPerInbox: number;
  maxBodyBytes: number;
  maxCustomResponseBytes: number;
  ingestRateLimitPerMin: number;
  replayRateLimitPerMin: number;
}

// ---------------------------------------------------------------------------
// Error contract: every non-2xx API and ingest response is `{ code, message }`.
// ---------------------------------------------------------------------------

export const ERROR_STATUS = {
  unauthorized: 401,
  setup_required: 503,
  not_found: 404,
  gone: 410,
  rate_limited: 429,
  invalid_request: 400,
  invalid_target: 400,
  quota: 503,
  limit_reached: 409,
  upgrade_required: 426,
  internal_error: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export interface ApiError {
  code: ErrorCode;
  message: string;
  /** Seconds to wait before retrying (rate_limited, quota). Mirrors the Retry-After header. */
  retryAfter?: number;
  /** Epoch ms when Cloudflare free-plan daily quotas reset (00:00 UTC). Only on `quota`. */
  resetAt?: number;
}

export interface SetupRequiredError extends ApiError {
  code: "setup_required";
  reason: "missing" | "too_short" | "placeholder";
}

// ---------------------------------------------------------------------------
// HTTP responses
// ---------------------------------------------------------------------------

export interface HealthResponse {
  ok: true;
  status: "up";
  setup: "ready" | "setup_required";
  reason?: SetupRequiredError["reason"];
}

export interface EventsPage {
  events: WebhookEventSummary[];
  /** Pass as `?before=` to fetch the next (older) page; null when there is none. */
  nextCursor: string | null;
}

// ---------------------------------------------------------------------------
// Live feed: first client message is `auth`; the server answers `ready`.
// ---------------------------------------------------------------------------

export type LiveClientMessage = { type: "auth"; token: string };

export type LiveServerMessage =
  | { type: "ready" }
  | { type: "event"; event: WebhookEventSummary }
  | { type: "cleared" };
