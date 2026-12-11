import { DurableObject } from "cloudflare:workers";
import { LIMITS } from "../../shared/constants";
import type { InboxSummary } from "../../shared/contract";
import { WeirError } from "../errors";
import type { Env } from "../types";

type RegistryRow = Record<string, SqlStorageValue> & {
  id: string;
  name: string;
  created_at: number;
  last_event_at: number | null;
  approx_count: number;
};

export const REGISTRY_NAME = "default";

const COLUMNS = "id, name, created_at, last_event_at, approx_count";

function rowToSummary(row: RegistryRow): InboxSummary {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    lastEventAt: row.last_event_at,
    approxCount: row.approx_count,
  };
}

/** Index of all inboxes. Single instance, so the inbox cap is exact. */
export class RegistryDurableObject extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS inboxes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_event_at INTEGER,
        approx_count INTEGER NOT NULL DEFAULT 0
      ) WITHOUT ROWID;
    `);
  }

  list(): InboxSummary[] {
    return this.ctx.storage.sql
      .exec<RegistryRow>(`SELECT ${COLUMNS} FROM inboxes ORDER BY created_at DESC`)
      .toArray()
      .map(rowToSummary);
  }

  create(input: { id: string; name: string; createdAt: number }): InboxSummary {
    const sql = this.ctx.storage.sql;
    const { cnt } = sql.exec<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM inboxes").one();
    if (cnt >= LIMITS.maxInboxes) {
      throw new WeirError(
        "limit_reached",
        `Maximum of ${LIMITS.maxInboxes} inboxes reached on this instance. Delete an unused inbox first.`,
      );
    }
    sql.exec(
      "INSERT INTO inboxes (id, name, created_at, last_event_at, approx_count) VALUES (?, ?, ?, NULL, 0)",
      input.id,
      input.name,
      input.createdAt,
    );
    return {
      id: input.id,
      name: input.name,
      createdAt: input.createdAt,
      lastEventAt: null,
      approxCount: 0,
    };
  }

  rename(id: string, name: string): void {
    this.ctx.storage.sql.exec("UPDATE inboxes SET name = ? WHERE id = ?", name, id);
  }

  remove(id: string): void {
    this.ctx.storage.sql.exec("DELETE FROM inboxes WHERE id = ?", id);
  }

  /** Updates only existing rows, so a late report can never resurrect a deleted inbox. */
  reportStats(id: string, approxCount: number, lastEventAt: number | null): void {
    this.ctx.storage.sql.exec(
      "UPDATE inboxes SET last_event_at = ?, approx_count = ? WHERE id = ?",
      lastEventAt,
      approxCount,
      id,
    );
  }
}
