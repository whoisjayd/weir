import { LIMITS } from "../../shared/constants";
import { createSignedInboxId, verifySignedInboxId } from "../auth/inbox-id";
import { verifyBearerToken } from "../auth/token";
import { errorResponse, jsonResponse, WeirError } from "../errors";
import { readStreamWithLimit } from "../ingest/ingest";
import { getQuotaLimits } from "../limits/config";
import { REGISTRY_NAME } from "../registry/registry-do";
import { validateReplayUrl } from "../replay/ssrf";
import type { Env } from "../types";

const UNTITLED = "Untitled Inbox";

function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** Splits a pathname into decoded segments; null when any segment is malformed. */
export function decodeSegments(pathname: string): string[] | null {
  const out: string[] = [];
  for (const raw of pathname.split("/").slice(1)) {
    const decoded = safeDecode(raw);
    if (decoded === null) return null;
    out.push(decoded);
  }
  return out;
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const { bytes, truncated } = await readStreamWithLimit(
    request.body,
    request.headers.get("content-length"),
    LIMITS.apiJsonMaxBytes,
  );
  if (truncated) throw new WeirError("invalid_request", "Request body is too large.");
  if (bytes.byteLength === 0) return {};
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  throw new WeirError("invalid_request", "Request body must be a JSON object.");
}

function readName(raw: unknown, { required }: { required: boolean }): string {
  if (raw === undefined && !required) return UNTITLED;
  if (typeof raw !== "string") throw new WeirError("invalid_request", "name must be a string.");
  const trimmed = raw.trim().replace(/\s+/g, " ").slice(0, LIMITS.inboxNameMaxChars);
  if (!trimmed) {
    if (required) throw new WeirError("invalid_request", "name must not be empty.");
    return UNTITLED;
  }
  return trimmed;
}

function readPageParams(url: URL): { limit: number; before: string | null } {
  const rawLimit = url.searchParams.get("limit");
  let limit: number = LIMITS.pageSizeDefault;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit))
      throw new WeirError("invalid_request", "limit must be an integer.");
    limit = Math.min(LIMITS.pageSizeMax, Math.max(1, Number(rawLimit)));
  }
  return { limit, before: url.searchParams.get("before") || null };
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

export async function handleApi(
  request: Request,
  url: URL,
  env: Env,
  adminToken: string,
): Promise<Response> {
  if (!(await verifyBearerToken(request, adminToken))) {
    return errorResponse("unauthorized", "Invalid or missing admin token.");
  }
  const segments = decodeSegments(url.pathname)?.slice(1); // drop "api"
  if (!segments) return errorResponse("not_found", "Not found.");

  const method = request.method.toUpperCase() as Method;
  const [resource, id, sub, eventId, action] = segments;
  const limits = getQuotaLimits(env);
  const registry = env.REGISTRY_DO.getByName(REGISTRY_NAME);

  if (resource === "auth" && id === "verify" && segments.length === 2 && method === "GET") {
    return jsonResponse({ ok: true, limits });
  }
  if (resource !== "inboxes") return errorResponse("not_found", "Unknown API route.");

  if (segments.length === 1) {
    if (method === "GET") return jsonResponse({ inboxes: await registry.list(), limits });
    if (method === "POST") {
      const name = readName((await readJson(request)).name, { required: false });
      return await createInbox(env, adminToken, name);
    }
    return errorResponse("not_found", "Unknown API route.");
  }

  if (!id || !(await verifySignedInboxId(id, adminToken))) {
    return errorResponse("not_found", "Inbox not found.");
  }
  const inbox = env.INBOX_DO.getByName(id);

  if (segments.length === 2) {
    if (method === "GET") return jsonResponse({ inbox: await inbox.getMeta() });
    if (method === "PATCH") {
      const name = readName((await readJson(request)).name, { required: true });
      const detail = await inbox.rename(name);
      await registry.rename(id, name);
      return jsonResponse({ inbox: detail });
    }
    if (method === "DELETE") {
      try {
        await inbox.deleteInbox();
      } finally {
        // Also when the inbox was already gone, so a retry heals a missed registry update.
        await registry.remove(id);
      }
      return jsonResponse({ ok: true });
    }
  }

  if (sub === "response" && segments.length === 3 && method === "PATCH") {
    return jsonResponse({ response: await inbox.setResponse(await readJson(request)) });
  }

  if (sub === "events") {
    if (segments.length === 3 && method === "GET") {
      const { limit, before } = readPageParams(url);
      return jsonResponse(await inbox.listEvents(limit, before));
    }
    if (segments.length === 3 && method === "DELETE") {
      await inbox.clearEvents();
      return jsonResponse({ ok: true });
    }
    if (eventId && segments.length === 4 && method === "GET") {
      return jsonResponse(await inbox.getEvent(eventId));
    }
    if (eventId && action === "replay" && segments.length === 5 && method === "POST") {
      const body = await readJson(request);
      if (typeof body.targetUrl !== "string") {
        throw new WeirError("invalid_request", "targetUrl is required.");
      }
      const checked = validateReplayUrl(body.targetUrl, url.hostname);
      if (!checked.ok) throw new WeirError("invalid_target", checked.reason);
      return jsonResponse({ replay: await inbox.replayEvent(eventId, checked.url.toString()) });
    }
  }
  return errorResponse("not_found", "Unknown API route.");
}

async function createInbox(env: Env, adminToken: string, name: string): Promise<Response> {
  const id = await createSignedInboxId(adminToken);
  const input = { id, name, createdAt: Date.now() };
  const registry = env.REGISTRY_DO.getByName(REGISTRY_NAME);
  const summary = await registry.create(input);
  try {
    await env.INBOX_DO.getByName(id).init(input);
  } catch (err) {
    await registry.remove(id);
    throw err;
  }
  return jsonResponse({ inbox: summary }, 201);
}
