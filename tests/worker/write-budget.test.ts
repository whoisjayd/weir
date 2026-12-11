import { reset } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { getQuotaLimits } from "../../src/worker/limits/config";
import { countEvents, createInbox, ingestId, testEnv, trackRowsWritten } from "./helpers";

afterEach(() => reset());

describe("write budget", () => {
  it("keeps stored events bounded by the per-inbox cap while ingesting", async () => {
    const cap = getQuotaLimits(testEnv).maxEventsPerInbox;
    const id = await createInbox();
    const total = cap + Math.ceil(cap * 0.6); // stays below the 120/min rate limit
    let peak = 0;
    for (let i = 0; i < total; i++) {
      await ingestId(id, { body: `event-${i}` });
      peak = Math.max(peak, await countEvents(id));
    }
    expect(peak).toBeLessThanOrEqual(cap + Math.max(5, Math.ceil(cap * 0.1)));
    expect(await countEvents(id)).toBeGreaterThanOrEqual(cap);
  });

  it("writes about one row per steady-state ingest", async () => {
    const cap = getQuotaLimits(testEnv).maxEventsPerInbox;
    const id = await createInbox();
    for (let i = 0; i < cap; i++) await ingestId(id, { body: "warmup" });

    const written = await trackRowsWritten(id);
    const perIngest: number[] = [];
    for (let i = 0; i < 40; i++) {
      const before = written.reduce((a, b) => a + b, 0);
      await ingestId(id, { body: `steady-${i}` });
      perIngest.push(written.reduce((a, b) => a + b, 0) - before);
    }
    expect(Math.min(...perIngest)).toBe(1);
    const average = perIngest.reduce((a, b) => a + b, 0) / perIngest.length;
    expect(average).toBeLessThanOrEqual(2);
  });

  it("deletes the oldest events first when trimming", async () => {
    const cap = getQuotaLimits(testEnv).maxEventsPerInbox;
    const id = await createInbox();
    const ids: string[] = [];
    for (let i = 0; i < cap + 20; i++) ids.push(await ingestId(id, { body: `e${i}` }));
    const { api } = await import("./helpers");
    const page = (await (await api(`/api/inboxes/${id}/events?limit=200`)).json()) as {
      events: Array<{ id: string }>;
    };
    expect(page.events[0]?.id).toBe(ids[ids.length - 1]);
    expect(page.events.map((e) => e.id)).toEqual(ids.slice(-page.events.length).reverse());
  });
});
