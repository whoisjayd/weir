import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { api, createInbox, ingest, ingestId, testEnv } from "./helpers";

afterEach(() => reset());

async function storedRows(id: string) {
  return runInDurableObject(testEnv.INBOX_DO.getByName(id), async (_i, state) => {
    const sql = state.storage.sql;
    const count = (table: string) =>
      sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`).one().n;
    return {
      events: count("events"),
      replays: count("replays"),
      settings: sql
        .exec<{ key: string }>("SELECT key FROM settings ORDER BY key")
        .toArray()
        .map((r) => r.key),
      alarm: await state.storage.getAlarm(),
    };
  });
}

describe("deleting an inbox", () => {
  it("wipes events, replays and settings, keeping only the tombstone", async () => {
    const id = await createInbox("Doomed");
    const eventId = await ingestId(id, { body: "secret-payload" });
    await runInDurableObject(testEnv.INBOX_DO.getByName(id), (_i, state) => {
      state.storage.sql.exec(
        "INSERT INTO replays (id, event_id, target_url, status, duration_ms, response_snippet, error, created_at) VALUES (?, ?, 'https://x.example.org', 200, 1, '', NULL, 0)",
        `${eventId}:1`,
        eventId,
      );
    });
    expect((await storedRows(id)).alarm).not.toBeNull();

    expect((await api(`/api/inboxes/${id}`, { method: "DELETE" })).status).toBe(200);

    expect(await storedRows(id)).toEqual({
      events: 0,
      replays: 0,
      settings: ["deleted"],
      alarm: null,
    });
  });

  it("answers 410 gone on every route afterwards, including a second delete", async () => {
    const id = await createInbox();
    const eventId = await ingestId(id, { body: "x" });
    await api(`/api/inboxes/${id}`, { method: "DELETE" });

    const attempts: Array<[string, RequestInit & { json?: unknown }]> = [
      [`/api/inboxes/${id}`, {}],
      [`/api/inboxes/${id}`, { method: "PATCH", json: { name: "Back" } }],
      [`/api/inboxes/${id}`, { method: "DELETE" }],
      [`/api/inboxes/${id}/events`, {}],
      [`/api/inboxes/${id}/events`, { method: "DELETE" }],
      [`/api/inboxes/${id}/events/${eventId}`, {}],
      [`/api/inboxes/${id}/response`, { method: "PATCH", json: { status: 201 } }],
      [
        `/api/inboxes/${id}/events/${eventId}/replay`,
        { method: "POST", json: { targetUrl: "https://example.org/hook" } },
      ],
    ];
    for (const [path, init] of attempts) {
      const res = await api(path, init);
      expect(res.status, `${init.method ?? "GET"} ${path}`).toBe(410);
      expect(((await res.json()) as { code: string }).code).toBe("gone");
    }
    expect((await ingest(id, { body: "late" })).status).toBe(410);
    expect(await storedRows(id)).toMatchObject({ events: 0, settings: ["deleted"], alarm: null });

    const list = (await (await api("/api/inboxes")).json()) as { inboxes: Array<{ id: string }> };
    expect(list.inboxes.map((i) => i.id)).not.toContain(id);
  });
});

describe("clearing events", () => {
  it("empties events and replays, keeps settings and removes the alarm", async () => {
    const id = await createInbox("Keep me");
    await ingestId(id, { body: "x" });
    expect((await storedRows(id)).alarm).not.toBeNull();
    expect((await api(`/api/inboxes/${id}/events`, { method: "DELETE" })).status).toBe(200);

    const rows = await storedRows(id);
    expect(rows.events).toBe(0);
    expect(rows.alarm).toBeNull();
    expect(rows.settings).toContain("name");
    expect((await ingest(id, { body: "again" })).status).toBe(200);
  });
});
