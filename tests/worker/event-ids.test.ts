import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInbox, ingest, recordInsertOrder, testEnv } from "./helpers";

afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

describe("event ids", () => {
  it("are unique and increase in processing order under 100 concurrent ingests", async () => {
    const id = await createInbox();
    const order = await recordInsertOrder(id);
    const responses = await Promise.all(
      Array.from({ length: 100 }, (_, i) => ingest(id, { body: `n=${i}` }, `?n=${i}`)),
    );
    expect(responses.every((r) => r.status === 200)).toBe(true);
    const ids = responses.map((r) => r.headers.get("x-weir-event-id"));

    expect(new Set(ids).size).toBe(100);
    expect(order).toHaveLength(100);
    expect(order).toEqual([...order].sort());
    expect(new Set(order).size).toBe(100);
  });

  it("keep increasing when many events share a millisecond or the clock stalls or steps back", async () => {
    const id = await createInbox();
    const order = await recordInsertOrder(id);
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = Date.now();
    const times = [start, start, start, start - 50, start - 50, start + 1, start + 1];
    for (const time of times) {
      vi.setSystemTime(time);
      expect((await ingest(id, { body: "x" })).status).toBe(200);
    }
    expect(order).toHaveLength(times.length);
    for (let i = 1; i < order.length; i++) expect(order[i]! > order[i - 1]!).toBe(true);
  });

  it("continue after the newest stored id when a restarted object sees an earlier clock", async () => {
    const id = await createInbox();
    const future = `${(Date.now() + 3_600_000).toString(36).padStart(10, "0")}-zzzz`;
    await runInDurableObject(testEnv.INBOX_DO.getByName(id), (_i, state) => {
      state.storage.sql.exec(
        "INSERT INTO events (id, arrived_at, method, path, query, headers, body, body_encoding, original_size, truncated) VALUES (?, 0, 'GET', '/', '', '{}', '', 'text', 0, 0)",
        future,
      );
    });
    const res = await ingest(id, { body: "after" });
    expect(res.headers.get("x-weir-event-id")! > future).toBe(true);
  });
});
