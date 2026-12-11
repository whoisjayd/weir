import { env, runInDurableObject, SELF } from "cloudflare:test";
import { expect } from "vitest";
import type { Env } from "../../src/worker/types";

export const TOKEN = "weir-test-admin-token-at-least-24-chars";
export const ORIGIN = "https://weir.test";
export const testEnv = env as unknown as Env;

export function authHeaders(extra?: Record<string, string>): Record<string, string> {
  return { authorization: `Bearer ${TOKEN}`, ...extra };
}

export function api(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const { json, headers, ...rest } = init;
  return SELF.fetch(`${ORIGIN}${path}`, {
    ...rest,
    headers: {
      ...authHeaders(json === undefined ? {} : { "content-type": "application/json" }),
      ...(headers as Record<string, string> | undefined),
    },
    body: json === undefined ? rest.body : JSON.stringify(json),
  });
}

export async function createInbox(name = "Test Inbox"): Promise<string> {
  const res = await api("/api/inboxes", { method: "POST", json: { name } });
  expect(res.status).toBe(201);
  return ((await res.json()) as { inbox: { id: string } }).inbox.id;
}

export function ingest(inboxId: string, init: RequestInit = {}, path = ""): Promise<Response> {
  return SELF.fetch(`${ORIGIN}/i/${inboxId}${path}`, { method: "POST", ...init });
}

export async function ingestId(
  inboxId: string,
  init: RequestInit = {},
  path = "",
): Promise<string> {
  const res = await ingest(inboxId, init, path);
  expect(res.status).toBe(200);
  return res.headers.get("x-weir-event-id") as string;
}

/** Records `rowsWritten` of every SQL statement the inbox runs until the returned function is called. */
export async function trackRowsWritten(inboxId: string): Promise<number[]> {
  const written: number[] = [];
  await runInDurableObject(testEnv.INBOX_DO.getByName(inboxId), (_instance, state) => {
    const sql = state.storage.sql;
    const exec = sql.exec.bind(sql);
    sql.exec = ((...args: Parameters<typeof exec>) => {
      const cursor = exec(...args);
      written.push(cursor.rowsWritten);
      return cursor;
    }) as typeof sql.exec;
  });
  return written;
}

export async function countEvents(inboxId: string): Promise<number> {
  return runInDurableObject(testEnv.INBOX_DO.getByName(inboxId), (_i, state) => {
    return state.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM events").one().n;
  });
}

/** Event ids in the order the inbox inserted them (statement parameters, no SQL text). */
export async function recordInsertOrder(inboxId: string): Promise<string[]> {
  const order: string[] = [];
  await runInDurableObject(testEnv.INBOX_DO.getByName(inboxId), (_instance, state) => {
    const sql = state.storage.sql;
    const exec = sql.exec.bind(sql);
    sql.exec = ((query: string, ...bindings: unknown[]) => {
      if (/^\s*INSERT INTO events/i.test(query)) order.push(String(bindings[0]));
      return exec(query, ...bindings);
    }) as typeof sql.exec;
  });
  return order;
}

/** SQL text of every statement the inbox runs from now on. */
export async function recordStatements(inboxId: string): Promise<string[]> {
  const statements: string[] = [];
  await runInDurableObject(testEnv.INBOX_DO.getByName(inboxId), (_instance, state) => {
    const sql = state.storage.sql;
    const exec = sql.exec.bind(sql);
    sql.exec = ((query: string, ...bindings: unknown[]) => {
      statements.push(query.replace(/\s+/g, " ").trim());
      return exec(query, ...bindings);
    }) as typeof sql.exec;
  });
  return statements;
}

/** Counts `getAlarm` / `setAlarm` / `deleteAlarm` calls the inbox makes from now on. */
export async function countAlarmCalls(
  inboxId: string,
): Promise<{ getAlarm: number; setAlarm: number; deleteAlarm: number }> {
  const calls = { getAlarm: 0, setAlarm: 0, deleteAlarm: 0 };
  await runInDurableObject(testEnv.INBOX_DO.getByName(inboxId), (_instance, state) => {
    const storage = state.storage as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const name of ["getAlarm", "setAlarm", "deleteAlarm"] as const) {
      const original = storage[name]!.bind(storage);
      storage[name] = (...args: unknown[]) => {
        calls[name]++;
        return original(...args);
      };
    }
  });
  return calls;
}
