import { HEADERS, LIMITS } from "../../shared/constants";
import type { InboxResponseConfig } from "../../shared/contract";

/** Webhook senders and browser based tools may call an inbox from any origin. */

export function corsHeaders(): Headers {
  return new Headers({
    "access-control-allow-origin": "*",
    "access-control-expose-headers": HEADERS.eventId,
  });
}

/** Preflights are answered without touching the inbox, so they are never stored. */
export function preflightResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "*",
      "access-control-allow-headers": "*",
      "access-control-max-age": String(LIMITS.corsPreflightMaxAgeSeconds),
    },
  });
}

const NO_BODY_STATUSES = new Set([204, 205, 304]);

/** The sender's answer: the configured response, or a JSON ack carrying the event id. */
export function buildIngestResponse(config: InboxResponseConfig, eventId: string): Response {
  const headers = corsHeaders();
  headers.set(HEADERS.eventId, eventId);
  headers.set("cache-control", "no-store");
  if (NO_BODY_STATUSES.has(config.status)) {
    return new Response(null, { status: config.status, headers });
  }
  headers.set("content-type", config.contentType);
  const body = config.body ?? JSON.stringify({ ok: true, eventId });
  return new Response(body, { status: config.status, headers });
}
