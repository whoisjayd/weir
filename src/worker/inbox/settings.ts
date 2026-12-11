import type { InboxDetail } from "../../shared/contract";
import { getQuotaLimits } from "../limits/config";
import type { Env } from "../types";
import { sanitizeStoredResponse } from "./response-config";

type SettingRow = Record<string, SqlStorageValue> & { key: string; value: string };

export const DEFAULT_NAME = "Untitled Inbox";

/**
 * Key/value settings of one inbox. Every wake of the object would otherwise re-read them on
 * each request, so they are cached in memory and every write goes through this class.
 */
export class SettingsStore {
  private cache: Map<string, string> | null = null;

  constructor(private readonly sql: SqlStorage) {}

  private load(): Map<string, string> {
    if (!this.cache) {
      this.cache = new Map(
        this.sql
          .exec<SettingRow>("SELECT key, value FROM settings")
          .toArray()
          .map((row) => [row.key, row.value]),
      );
    }
    return this.cache;
  }

  get(key: string): string | undefined {
    return this.load().get(key);
  }

  set(key: string, value: string): void {
    this.sql.exec(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      key,
      value,
    );
    this.load().set(key, value);
  }

  remove(key: string): void {
    if (!this.load().delete(key)) return;
    this.sql.exec("DELETE FROM settings WHERE key = ?", key);
  }

  /** Forgets the cache after the table was replaced wholesale. */
  reset(): void {
    this.cache = null;
  }

  /** Epoch ms of the next daily cleanup, or null when no events are waiting for one. */
  nextCleanupAt(): number | null {
    const raw = this.get("next_cleanup_at");
    return raw === undefined ? null : Number(raw);
  }

  /** True once the inbox was deleted; the tombstone outlives every other setting. */
  isDeleted(): boolean {
    return this.get("deleted") === "1";
  }

  detail(env: Pick<Env, "RETENTION_DAYS" | "MAX_EVENTS_PER_INBOX">): InboxDetail | null {
    const createdAt = this.get("created_at");
    const id = this.get("inbox_id");
    if (!createdAt || !id) return null;
    const limits = getQuotaLimits(env);
    return {
      id,
      name: this.get("name") ?? DEFAULT_NAME,
      createdAt: Number.parseInt(createdAt, 10) || 0,
      deleted: this.isDeleted(),
      response: sanitizeStoredResponse({
        status: Number.parseInt(this.get("response_status") ?? "", 10),
        contentType: this.get("response_content_type"),
        body: this.get("response_body"),
      }),
      retentionDays: limits.retentionDays,
      maxEventsPerInbox: limits.maxEventsPerInbox,
    };
  }
}
