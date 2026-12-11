import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import type { EventsPage } from "../../src/shared/contract";
import { api, createInbox, ingest, ingestId, testEnv } from "./helpers";

afterEach(() => reset());

async function seed(id: string, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push(await ingestId(id, { body: String(i) }));
  return ids;
}

async function page(id: string, query = ""): Promise<EventsPage> {
  const res = await api(`/api/inboxes/${id}/events${query}`);
  expect(res.status).toBe(200);
  return (await res.json()) as EventsPage;
}

describe("events list", () => {
  it("returns exactly { events, nextCursor }, newest first", async () => {
    const id = await createInbox();
    const ids = await seed(id, 3);
    const result = await page(id);
    expect(Object.keys(result).sort()).toEqual(["events", "nextCursor"]);
    expect(result.events.map((e) => e.id)).toEqual([...ids].reverse());
    expect(result.nextCursor).toBeNull();
  });

  it("pages with the last id of the page as cursor and ends with a null cursor", async () => {
    const id = await createInbox();
    const ids = await seed(id, 5);
    const newestFirst = [...ids].reverse();

    const first = await page(id, "?limit=2");
    expect(first.events.map((e) => e.id)).toEqual(newestFirst.slice(0, 2));
    expect(first.nextCursor).toBe(newestFirst[1]);

    const second = await page(id, `?limit=2&before=${first.nextCursor}`);
    expect(second.events.map((e) => e.id)).toEqual(newestFirst.slice(2, 4));

    const third = await page(id, `?limit=2&before=${second.nextCursor}`);
    expect(third.events.map((e) => e.id)).toEqual(newestFirst.slice(4));
    expect(third.nextCursor).toBeNull();
  });

  it("defaults to 50 and caps at 200 per page", async () => {
    const id = await createInbox();
    await runInDurableObject(testEnv.INBOX_DO.getByName(id), (_i, state) => {
      for (let i = 0; i < 230; i++) {
        state.storage.sql.exec(
          "INSERT INTO events (id, arrived_at, method, path, query, headers, content_type, body, body_encoding, original_size, truncated) VALUES (?, 0, 'GET', '/', '', '{}', NULL, '', 'text', 0, 0)",
          `0000000001-${i.toString(36).padStart(4, "0")}`,
        );
      }
    });
    expect((await page(id)).events).toHaveLength(50);
    expect((await page(id, "?limit=1000")).events).toHaveLength(200);
    expect((await page(id, "?limit=0")).events).toHaveLength(1);
  });

  it("rejects a non-numeric limit with invalid_request", async () => {
    const id = await createInbox();
    const res = await api(`/api/inboxes/${id}/events?limit=abc`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("invalid_request");
  });

  it("reads the content type from its own column instead of parsing headers", async () => {
    const id = await createInbox();
    await ingest(id, { headers: { "content-type": "text/plain" }, body: "x" });
    await runInDurableObject(testEnv.INBOX_DO.getByName(id), (_i, state) => {
      state.storage.sql.exec("UPDATE events SET headers = 'not json'");
    });
    const result = await page(id);
    expect(result.events[0]?.contentType).toBe("text/plain");
  });
});
