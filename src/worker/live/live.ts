import { LIVE } from "../../shared/constants";
import type { LiveClientMessage, LiveServerMessage } from "../../shared/contract";
import { timingSafeEqualStr } from "../auth/token";
import { log } from "../errors";

/** Survives hibernation, so authentication state never depends on object memory. */
interface Attachment {
  authed: boolean;
  connectedAt: number;
}

const encoder = new TextEncoder();
/** Codes that must never be sent in a close frame. */
const RESERVED_CLOSE_CODES = new Set([1004, 1005, 1006, 1015]);

function attachmentOf(ws: WebSocket): Attachment | null {
  return ws.deserializeAttachment() as Attachment | null;
}

export function closeSocket(ws: WebSocket, code: number, reason: string): void {
  let safe = reason;
  while (encoder.encode(safe).byteLength > LIVE.closeReasonMaxBytes) safe = safe.slice(0, -1);
  log("info", { route: "live.close", closeCode: code });
  try {
    ws.close(code, safe);
  } catch {
    // Already closed.
  }
}

/** The close code to echo back: a client may send 1005 (none) or other codes we cannot reuse. */
export function replyCloseCode(code: number): number {
  const valid = code >= 1000 && code <= 4999 && !RESERVED_CLOSE_CODES.has(code);
  return valid ? code : 1000;
}

export function send(ws: WebSocket, message: LiveServerMessage): void {
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // Closed or broken socket; the runtime delivers its close event.
  }
}

/** Accepts a hibernatable socket that must authenticate with its first message. */
export function acceptSocket(
  ctx: DurableObjectState,
  now: number,
): { client: WebSocket; server: WebSocket } {
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  ctx.acceptWebSocket(server);
  server.serializeAttachment({ authed: false, connectedAt: now } satisfies Attachment);
  return { client, server };
}

export function broadcast(ctx: DurableObjectState, message: LiveServerMessage): void {
  const sockets = ctx.getWebSockets();
  if (sockets.length === 0) return;
  const payload = JSON.stringify(message);
  for (const ws of sockets) {
    if (!attachmentOf(ws)?.authed) continue;
    try {
      ws.send(payload);
    } catch {
      // Closed or broken socket.
    }
  }
}

export function closeAllSockets(ctx: DurableObjectState, code: number, reason: string): void {
  for (const ws of ctx.getWebSockets()) closeSocket(ws, code, reason);
}

/**
 * Closes sockets that did not authenticate in time. Returns when the next still-waiting socket
 * runs out of time, or null when every socket is authenticated.
 */
export function sweepUnauthenticated(ctx: DurableObjectState, now: number): number | null {
  let nextDeadline: number | null = null;
  for (const ws of ctx.getWebSockets()) {
    const att = attachmentOf(ws);
    if (att?.authed) continue;
    const deadline = (att?.connectedAt ?? 0) + LIVE.authWindowMs;
    if (deadline <= now) {
      closeSocket(ws, LIVE.closeCode.unauthorized, "Authentication timeout");
    } else if (nextDeadline === null || deadline < nextDeadline) {
      nextDeadline = deadline;
    }
  }
  return nextDeadline;
}

function parseClientMessage(text: string): { type?: unknown; token?: unknown } | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Handles one client frame. Anything but text is a protocol error (frames may arrive as Blob). */
export async function handleSocketMessage(
  ws: WebSocket,
  message: unknown,
  adminToken: string,
  now: number = Date.now(),
): Promise<void> {
  const { badRequest, unauthorized } = LIVE.closeCode;
  if (typeof message !== "string") {
    closeSocket(ws, badRequest, "Only text messages are supported");
    return;
  }
  const att = attachmentOf(ws);
  if (!att) {
    closeSocket(ws, unauthorized, "Not authenticated");
    return;
  }
  const parsed = parseClientMessage(message);
  if (!parsed) {
    closeSocket(ws, badRequest, "Messages must be JSON objects");
    return;
  }
  if (att.authed) return; // The server has nothing to ask of an authenticated client.

  if (now - att.connectedAt >= LIVE.authWindowMs) {
    closeSocket(ws, unauthorized, "Authentication timeout");
    return;
  }
  if (parsed.type !== "auth") {
    closeSocket(ws, badRequest, "Send an auth message first");
    return;
  }
  const { token } = parsed as Partial<LiveClientMessage>;
  if (typeof token !== "string" || !(await timingSafeEqualStr(token.trim(), adminToken))) {
    closeSocket(ws, unauthorized, "Invalid or missing token");
    return;
  }
  ws.serializeAttachment({ authed: true, connectedAt: att.connectedAt } satisfies Attachment);
  send(ws, { type: "ready" });
}
