import type { ReplayRecord, WebhookEvent, WebhookEventSummary } from "../../shared/contract";

export type EventRow = Record<string, SqlStorageValue> & {
  id: string;
  arrived_at: number;
  method: string;
  path: string;
  query: string;
  content_type: string | null;
  headers?: string;
  body?: string;
  body_encoding?: string;
  original_size: number;
  truncated: number;
};

export type ReplayRow = Record<string, SqlStorageValue> & {
  id: string;
  event_id: string;
  target_url: string;
  status: number | null;
  duration_ms: number;
  response_snippet: string;
  error: string | null;
  created_at: number;
};

export function ensureSchema(sql: SqlStorage): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      arrived_at INTEGER NOT NULL,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      query TEXT NOT NULL,
      content_type TEXT,
      headers TEXT NOT NULL,
      body TEXT NOT NULL,
      body_encoding TEXT NOT NULL,
      original_size INTEGER NOT NULL,
      truncated INTEGER NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS replays (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      target_url TEXT NOT NULL,
      status INTEGER,
      duration_ms INTEGER NOT NULL,
      response_snippet TEXT NOT NULL,
      error TEXT,
      created_at INTEGER NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) WITHOUT ROWID;
  `);
}

export function rowToSummary(row: EventRow): WebhookEventSummary {
  return {
    id: row.id,
    arrivedAt: row.arrived_at,
    method: row.method,
    path: row.path,
    query: row.query,
    contentType: row.content_type,
    originalSize: row.original_size,
    truncated: row.truncated === 1,
  };
}

export function rowToReplay(row: ReplayRow): ReplayRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    targetUrl: row.target_url,
    status: row.status,
    durationMs: row.duration_ms,
    responseSnippet: row.response_snippet,
    error: row.error,
    createdAt: row.created_at,
  };
}

export function insertEvent(
  sql: SqlStorage,
  e: WebhookEventSummary & { headers: string; body: string; bodyEncoding: "text" | "base64" },
): void {
  sql.exec(
    `INSERT INTO events (
      id, arrived_at, method, path, query, content_type, headers, body, body_encoding, original_size, truncated
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.id,
    e.arrivedAt,
    e.method,
    e.path,
    e.query,
    e.contentType,
    e.headers,
    e.body,
    e.bodyEncoding,
    e.originalSize,
    e.truncated ? 1 : 0,
  );
}

export function listEventRows(sql: SqlStorage, limit: number, before: string | null): EventRow[] {
  const columns = "id, arrived_at, method, path, query, content_type, original_size, truncated";
  return before
    ? sql
        .exec<EventRow>(
          `SELECT ${columns} FROM events WHERE id < ? ORDER BY id DESC LIMIT ?`,
          before,
          limit,
        )
        .toArray()
    : sql.exec<EventRow>(`SELECT ${columns} FROM events ORDER BY id DESC LIMIT ?`, limit).toArray();
}

export function getEventRow(sql: SqlStorage, id: string): EventRow | undefined {
  return sql
    .exec<EventRow>(
      `SELECT id, arrived_at, method, path, query, content_type, headers, body, body_encoding, original_size, truncated
       FROM events WHERE id = ?`,
      id,
    )
    .toArray()[0];
}

export function rowToEvent(row: EventRow): WebhookEvent {
  let headers: Record<string, string> = {};
  try {
    headers = JSON.parse(row.headers ?? "{}") as Record<string, string>;
  } catch {
    headers = {};
  }
  return {
    ...rowToSummary(row),
    headers,
    body: row.body ?? "",
    bodyEncoding: row.body_encoding === "base64" ? "base64" : "text",
  };
}

export function getReplays(sql: SqlStorage, eventId: string): ReplayRecord[] {
  return sql
    .exec<ReplayRow>(
      `SELECT id, event_id, target_url, status, duration_ms, response_snippet, error, created_at
       FROM replays WHERE id >= ? AND id < ? ORDER BY id DESC`,
      `${eventId}:`,
      `${eventId};`,
    )
    .toArray()
    .map(rowToReplay);
}

/** Deleting costs rows written too, so trimming happens in batches once this much slack is used. */
function trimSlack(maxEvents: number): number {
  return Math.max(5, Math.ceil(maxEvents * 0.1));
}

/**
 * Event table with a maintained row counter, so the per-inbox cap is enforced on insert
 * without a COUNT(*) per request. Steady state costs one row written per ingest plus one
 * amortised row for the batched trim.
 */
export class EventStore {
  private count: number | null = null;

  constructor(private readonly sql: SqlStorage) {}

  size(): number {
    if (this.count === null) {
      this.count = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM events").one().n;
    }
    return this.count;
  }

  append(event: Parameters<typeof insertEvent>[1], maxEvents: number): void {
    const before = this.size();
    insertEvent(this.sql, event);
    this.count = before + 1;
    if (this.count > maxEvents + trimSlack(maxEvents)) this.trimTo(maxEvents);
  }

  /** Keeps the newest `maxEvents` rows. Replays of removed events go with them. */
  trimTo(maxEvents: number): void {
    const boundary = this.sql
      .exec<{ id: string }>(
        "SELECT id FROM events ORDER BY id DESC LIMIT 1 OFFSET ?",
        maxEvents - 1,
      )
      .toArray()[0];
    if (!boundary) return;
    this.removeBefore(boundary.id);
  }

  removeBefore(eventId: string): void {
    const deleted = this.sql.exec("DELETE FROM events WHERE id < ?", eventId).rowsWritten;
    this.sql.exec("DELETE FROM replays WHERE id < ?", eventId);
    this.count = Math.max(0, this.size() - deleted);
  }

  /** Re-reads the counter from storage; run once a day so it can never drift. */
  recount(): number {
    this.count = null;
    return this.size();
  }

  newestArrival(): number | null {
    const row = this.sql
      .exec<{ arrived_at: number }>("SELECT arrived_at FROM events ORDER BY id DESC LIMIT 1")
      .toArray()[0];
    return row?.arrived_at ?? null;
  }

  clear(): void {
    this.sql.exec("DELETE FROM events");
    this.sql.exec("DELETE FROM replays");
    this.count = 0;
  }
}

const ID_TIME_WIDTH = 10;
const ID_COUNTER_WIDTH = 4;

/** Lowest possible id for events that arrived at `ms`: everything below it is older. */
export function cutoffId(ms: number): string {
  return `${Math.max(0, Math.floor(ms)).toString(36).padStart(ID_TIME_WIDTH, "0")}-`;
}

/**
 * Ids sort by processing order: zero-padded base36 milliseconds, then a counter that restarts
 * each millisecond. The time never moves backwards, even if the clock stalls or steps back, and
 * after a restart it resumes from the newest stored id.
 */
export class EventIdGenerator {
  private lastMs: number | null = null;
  private counter = 0;

  constructor(private readonly sql: SqlStorage) {}

  next(now: number): string {
    if (this.lastMs === null) this.seed();
    const last = this.lastMs ?? 0;
    if (now > last) {
      this.lastMs = Math.floor(now);
      this.counter = 0;
    } else if (++this.counter >= 36 ** ID_COUNTER_WIDTH) {
      this.lastMs = last + 1;
      this.counter = 0;
    }
    const time = (this.lastMs ?? 0).toString(36).padStart(ID_TIME_WIDTH, "0");
    return `${time}-${this.counter.toString(36).padStart(ID_COUNTER_WIDTH, "0")}`;
  }

  private seed(): void {
    const newest = this.sql
      .exec<{ id: string }>("SELECT id FROM events ORDER BY id DESC LIMIT 1")
      .toArray()[0];
    const [time = "", suffix = ""] = newest?.id.split("-") ?? [];
    this.lastMs = Number.parseInt(time, 36) || 0;
    this.counter = Number.parseInt(suffix, 36) || 0;
  }
}
