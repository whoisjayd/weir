/**
 * Single source of truth for names, routes, limits and protocol constants.
 * Imported by the Worker, the dashboard and the CLI (type-only imports from the CLI).
 * Changing a value here changes the product contract: update docs/ in the same commit.
 */

export const PRODUCT = {
  name: "Weir",
  cliName: "weir",
  /** Prefix for every custom response header and internal header. */
  headerPrefix: "x-weir",
} as const;

export const HEADERS = {
  eventId: `${PRODUCT.headerPrefix}-event-id`,
  /** Worker-to-Durable-Object plumbing. Always stripped from inbound requests. */
  internalPrefix: `${PRODUCT.headerPrefix}-internal-`,
} as const;

export const ROUTES = {
  health: "/healthz",
  apiPrefix: "/api",
  ingestPrefix: "/i",
  wsPrefix: "/ws",
} as const;

export const STORAGE_KEYS = {
  token: "weir.token",
  theme: "weir.theme",
} as const;

export const ADMIN_TOKEN = {
  placeholder: "replace-with-random-string-at-least-24-chars",
  minLength: 24,
} as const;

export const INBOX_ID = {
  /** Random bytes in the id before the dot (16 bytes -> 22 base64url chars). */
  randomBytes: 16,
  /** Characters of the HMAC-SHA256 signature kept after the dot. */
  signatureChars: 22,
  /** Domain-separation label used to derive the signing key from the admin token. */
  signingPurpose: `${PRODUCT.headerPrefix}:inbox-id:v1`,
} as const;

export const LIMITS = {
  maxBodyBytes: 256 * 1024,
  maxInboxes: 20,
  ingestPerMinute: 120,
  replayPerMinute: 10,
  replayTimeoutMs: 10_000,
  replaySnippetBytes: 2048,
  customResponseMaxBytes: 4096,
  customResponseStatusMin: 200,
  customResponseStatusMax: 599,
  inboxNameMaxChars: 80,
  pageSizeDefault: 50,
  pageSizeMax: 200,
  retentionDays: { default: 7, min: 1, max: 30 },
  eventsPerInbox: { default: 500, min: 50, max: 2000 },
  registryReportIntervalMs: 60_000,
  /** Rate limits count requests per fixed window of this length. */
  rateWindowMs: 60_000,
  apiJsonMaxBytes: 16 * 1024,
  contentTypeMaxChars: 200,
  /** Longest error text echoed back from a failed replay. */
  errorTextMaxChars: 200,
  corsPreflightMaxAgeSeconds: 86_400,
} as const;

export const LIVE = {
  authWindowMs: 5000,
  /** Application close codes (4000-4999 is the range Cloudflare allows for custom codes). */
  closeCode: { badRequest: 4400, unauthorized: 4401, deleted: 4410 },
  reconnect: { minMs: 1000, maxMs: 30_000 },
  /** A WebSocket close reason may be at most 123 bytes. */
  closeReasonMaxBytes: 123,
  pingMessage: "ping",
  pongMessage: "pong",
  /** Clients send an application ping this often; a socket silent for three intervals is dead. */
  pingIntervalMs: 25_000,
  deadAfterMs: 75_000,
} as const;

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Header names whose values the dashboard masks until the user reveals them. */
export const MASKED_HEADER_NAMES = [
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
  "x-auth-token",
  "x-signature",
  "x-hub-signature",
  "x-hub-signature-256",
  "stripe-signature",
  "x-slack-signature",
  "x-shopify-hmac-sha256",
  "x-twilio-signature",
  "x-gitlab-token",
] as const;

/** Headers dropped on ingest, before anything is stored. */
export const DROPPED_INGEST_HEADER_PREFIXES = ["cf-", "x-forwarded-"] as const;
export const DROPPED_INGEST_HEADERS = ["x-real-ip"] as const;
