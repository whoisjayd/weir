import { DurableObject } from "cloudflare:workers";
import { DAY_MS, LIMITS, LIVE, ROUTES } from "../../shared/constants";
import type {
  EventsPage,
  InboxDetail,
  InboxResponseConfig,
  ReplayRecord,
  WebhookEvent,
  WebhookEventSummary,
} from "../../shared/contract";
import { errorResponse, log, WeirError, weirErrorResponse } from "../errors";
import { encodeStoredBody, readStreamWithLimit, sanitizeIngestHeaders } from "../ingest/ingest";
import { buildIngestResponse, corsHeaders } from "../ingest/response";
import { checkFixedWindowRateLimit, type RateLimitWindow } from "../limits/rate-limit";
import {
  acceptSocket,
  broadcast,
  closeAllSockets,
  closeSocket,
  handleSocketMessage,
  replyCloseCode,
  sweepUnauthenticated,
} from "../live/live";
import { REGISTRY_NAME } from "../registry/registry-do";
import { executeReplay } from "../replay/replay";
import type { Env } from "../types";
import { AlarmScheduler } from "./alarm";
import {
  cutoffId,
  EventIdGenerator,
  EventStore,
  ensureSchema,
  getEventRow,
  getReplays,
  listEventRows,
  rowToEvent,
  rowToSummary,
} from "./events";
import { applyResponseUpdate } from "./response-config";
import { SettingsStore } from "./settings";

export class InboxDurableObject extends DurableObject<Env> {
  private ingestWindow: RateLimitWindow = { windowStartMs: 0, count: 0 };
  private replayWindow: RateLimitWindow = { windowStartMs: 0, count: 0 };
  private lastRegistryReportAt = 0;
  private readonly events: EventStore;
  private readonly ids: EventIdGenerator;
  private readonly settings: SettingsStore;
  private readonly alarms: AlarmScheduler;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(LIVE.pingMessage, LIVE.pongMessage),
    );
    ensureSchema(ctx.storage.sql);
    this.events = new EventStore(ctx.storage.sql);
    this.ids = new EventIdGenerator(ctx.storage.sql);
    this.settings = new SettingsStore(ctx.storage.sql);
    this.alarms = new AlarmScheduler(ctx.storage);
  }

  private get sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  /** The inbox detail, or the typed error for a missing (404) or deleted (410) inbox. */
  private activeDetail(): InboxDetail {
    if (this.settings.isDeleted()) throw new WeirError("gone", "This inbox has been deleted.");
    const detail = this.settings.detail(this.env);
    if (!detail) throw new WeirError("not_found", "Inbox not found.");
    return detail;
  }

  private async reportStats(inboxId: string, approxCount: number, lastEventAt: number | null) {
    try {
      await this.env.REGISTRY_DO.getByName(REGISTRY_NAME).reportStats(
        inboxId,
        approxCount,
        lastEventAt,
      );
    } catch {
      // Registry updates are best-effort and must never fail webhook ingestion.
    }
  }

  // ---- Control plane (RPC) ------------------------------------------------

  init(input: { id: string; name: string; createdAt: number }): InboxDetail {
    this.settings.set("inbox_id", input.id);
    this.settings.set("name", input.name);
    this.settings.set("created_at", String(input.createdAt));
    this.settings.set("deleted", "0");
    this.settings.set("response_status", "200");
    this.settings.set("response_content_type", "application/json; charset=utf-8");
    return this.activeDetail();
  }

  getMeta(): InboxDetail {
    return this.activeDetail();
  }

  rename(name: string): InboxDetail {
    const detail = this.activeDetail();
    this.settings.set("name", name);
    return { ...detail, name };
  }

  setResponse(input: Record<string, unknown>): InboxResponseConfig {
    const next = applyResponseUpdate(this.activeDetail().response, input);
    this.settings.set("response_status", String(next.status));
    this.settings.set("response_content_type", next.contentType);
    if (next.body === null) this.settings.remove("response_body");
    else this.settings.set("response_body", next.body);
    return next;
  }

  listEvents(limit: number, before: string | null): EventsPage {
    this.activeDetail();
    const rows = listEventRows(this.sql, limit + 1, before);
    const hasMore = rows.length > limit;
    const events = (hasMore ? rows.slice(0, limit) : rows).map(rowToSummary);
    return {
      events,
      nextCursor: hasMore ? (events[events.length - 1]?.id ?? null) : null,
    };
  }

  getEvent(eventId: string): { event: WebhookEvent; replays: ReplayRecord[] } {
    this.activeDetail();
    const row = getEventRow(this.sql, eventId);
    if (!row) throw new WeirError("not_found", "Event not found.");
    return { event: rowToEvent(row), replays: getReplays(this.sql, eventId) };
  }

  async clearEvents(): Promise<void> {
    const detail = this.activeDetail();
    this.events.clear();
    this.settings.remove("next_cleanup_at");
    broadcast(this.ctx, { type: "cleared" });
    await this.syncAlarm();
    this.lastRegistryReportAt = Date.now();
    await this.reportStats(detail.id, 0, null);
  }

  /**
   * Irreversible. `deleteAll` drops the whole database file so the space is released; only the
   * tombstone is written back, which keeps answering 410 for old URLs.
   */
  async deleteInbox(): Promise<void> {
    this.activeDetail();
    closeAllSockets(this.ctx, LIVE.closeCode.deleted, "Inbox deleted");
    await this.alarms.set(null);
    await this.ctx.storage.deleteAll();
    ensureSchema(this.sql);
    this.settings.reset();
    this.events.recount();
    this.settings.set("deleted", "1");
  }

  async replayEvent(eventId: string, targetUrl: string): Promise<ReplayRecord> {
    this.activeDetail();
    const now = Date.now();
    const rate = checkFixedWindowRateLimit(this.replayWindow, LIMITS.replayPerMinute, now);
    if (!rate.allowed) {
      throw new WeirError(
        "rate_limited",
        `Replay rate limit exceeded (${LIMITS.replayPerMinute} req/min/inbox).`,
        { retryAfter: rate.retryAfterSec },
      );
    }
    const row = getEventRow(this.sql, eventId);
    if (!row) throw new WeirError("not_found", "Event not found.");

    const outcome = await executeReplay(
      {
        method: row.method,
        headers: row.headers ?? "{}",
        body: row.body ?? "",
        body_encoding: row.body_encoding ?? "text",
      },
      targetUrl,
    );
    const id = `${eventId}:${this.ids.next(now)}`;
    const replay: ReplayRecord = {
      id,
      eventId,
      targetUrl,
      status: outcome.status,
      durationMs: outcome.durationMs,
      responseSnippet: outcome.responseSnippet,
      error: outcome.error,
      createdAt: now,
    };
    this.sql.exec(
      `INSERT INTO replays (
        id, event_id, target_url, status, duration_ms, response_snippet, error, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      eventId,
      targetUrl,
      outcome.status,
      outcome.durationMs,
      outcome.responseSnippet,
      outcome.error,
      now,
    );
    return replay;
  }

  // ---- Data plane: ingest and live feed (fetch) ---------------------------

  async fetch(request: Request): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith(`${ROUTES.wsPrefix}/`)) return await this.upgradeLive(request);
      return await this.ingest(request, url);
    } catch (err) {
      const typed = weirErrorResponse(err);
      if (typed) return typed;
      throw err;
    }
  }

  /**
   * A deleted inbox still completes the upgrade and is then closed with 4410: browsers cannot read
   * the HTTP status of a failed upgrade, so only a close code tells the dashboard to stop retrying.
   */
  private async upgradeLive(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return errorResponse("upgrade_required", "Expected WebSocket upgrade.");
    }
    const deleted = this.settings.isDeleted();
    if (!deleted && !this.settings.detail(this.env)) {
      throw new WeirError("not_found", "Inbox not found.");
    }
    const now = Date.now();
    const { client, server } = acceptSocket(this.ctx, now);
    if (deleted) {
      closeSocket(server, LIVE.closeCode.deleted, "Inbox deleted");
    } else {
      await this.alarms.ensureBy(now + LIVE.authWindowMs);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  private async ingest(request: Request, url: URL): Promise<Response> {
    const detail = this.activeDetail();
    const now = Date.now();
    const rate = checkFixedWindowRateLimit(this.ingestWindow, LIMITS.ingestPerMinute, now);
    if (!rate.allowed) {
      return errorResponse(
        "rate_limited",
        `Ingest rate limit exceeded (${LIMITS.ingestPerMinute} req/min/inbox).`,
        { retryAfter: rate.retryAfterSec },
        corsHeaders(),
      );
    }

    const rest = url.pathname.slice(ROUTES.ingestPrefix.length + 1);
    const slash = rest.indexOf("/");
    const subpath = slash === -1 ? "/" : rest.slice(slash);
    const query = url.search.startsWith("?") ? url.search.slice(1) : "";
    const headersObj = sanitizeIngestHeaders(request.headers);
    const contentType = headersObj["content-type"] ?? null;
    const method = request.method.toUpperCase();

    const { bytes, originalSize, truncated } = await readStreamWithLimit(
      request.body,
      request.headers.get("content-length"),
      LIMITS.maxBodyBytes,
    );
    // The body read yields to other requests; the inbox may have been deleted in the meantime.
    this.activeDetail();
    const { body, bodyEncoding } = encodeStoredBody(bytes, contentType);
    const summary: WebhookEventSummary = {
      id: this.ids.next(now),
      arrivedAt: now,
      method,
      path: subpath,
      query,
      contentType,
      originalSize,
      truncated,
    };
    this.events.append(
      { ...summary, headers: JSON.stringify(headersObj), body, bodyEncoding },
      detail.maxEventsPerInbox,
    );
    broadcast(this.ctx, { type: "event", event: summary });

    if (this.settings.nextCleanupAt() === null) {
      this.settings.set("next_cleanup_at", String(now + DAY_MS));
      await this.alarms.ensureBy(now + DAY_MS);
    }
    if (now - this.lastRegistryReportAt >= LIMITS.registryReportIntervalMs) {
      this.lastRegistryReportAt = now;
      this.ctx.waitUntil(this.reportStats(detail.id, this.events.size(), now));
    }

    return buildIngestResponse(detail.response, summary.id);
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await handleSocketMessage(ws, message, this.env.ADMIN_TOKEN?.trim() ?? "");
  }

  // The runtime requires the server to answer a close with a valid code of its own.
  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    closeSocket(ws, replyCloseCode(code), "Closing");
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    closeSocket(ws, 1011, "WebSocket error");
  }

  /** Points the single alarm at whichever comes first: the cleanup or an auth deadline. */
  private async syncAlarm(
    authDeadline: number | null = sweepUnauthenticated(this.ctx, Date.now()),
  ) {
    const times = [this.settings.nextCleanupAt(), authDeadline].filter((t) => t !== null);
    await this.alarms.set(times.length > 0 ? Math.min(...times) : null);
  }

  async alarm(): Promise<void> {
    this.alarms.fired();
    const now = Date.now();
    const authDeadline = sweepUnauthenticated(this.ctx, now);
    const detail = this.settings.isDeleted() ? null : this.settings.detail(this.env);
    if (!detail) return;

    const cleanupAt = this.settings.nextCleanupAt();
    if (cleanupAt !== null && cleanupAt <= now) {
      this.events.removeBefore(cutoffId(now - detail.retentionDays * DAY_MS));
      this.events.trimTo(detail.maxEventsPerInbox);
      this.events.recount();
      log("info", { route: "alarm.cleanup", inbox: detail.id.slice(0, 8) });
      await this.reportStats(detail.id, this.events.size(), this.events.newestArrival());
      if (this.events.size() > 0) this.settings.set("next_cleanup_at", String(now + DAY_MS));
      else this.settings.remove("next_cleanup_at");
    }
    await this.syncAlarm(authDeadline);
  }
}
