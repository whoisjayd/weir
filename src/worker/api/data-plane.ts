import { verifySignedInboxId } from "../auth/inbox-id";
import { errorResponse } from "../errors";
import { preflightResponse } from "../ingest/response";
import type { Env } from "../types";
import { decodeSegments } from "./routes";

/** The inbox id from `/<prefix>/<id>/...`, or null when malformed or forged (no DO is touched). */
async function verifiedInboxId(url: URL, adminToken: string): Promise<string | null> {
  const id = decodeSegments(url.pathname)?.[1];
  return id && (await verifySignedInboxId(id, adminToken)) ? id : null;
}

export async function handleIngest(
  request: Request,
  url: URL,
  env: Env,
  adminToken: string,
): Promise<Response> {
  const id = await verifiedInboxId(url, adminToken);
  if (!id) return errorResponse("not_found", "Inbox not found.");
  if (request.method === "OPTIONS") return preflightResponse();
  return env.INBOX_DO.getByName(id).fetch(request);
}

export async function handleLive(
  request: Request,
  url: URL,
  env: Env,
  adminToken: string,
): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return errorResponse("upgrade_required", "Expected WebSocket upgrade.");
  }
  const id = await verifiedInboxId(url, adminToken);
  if (!id) return errorResponse("not_found", "Inbox not found.");
  return env.INBOX_DO.getByName(id).fetch(request);
}
