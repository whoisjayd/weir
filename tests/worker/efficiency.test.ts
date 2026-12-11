import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DAY_MS } from "../../src/shared/constants";
import { getQuotaLimits } from "../../src/worker/limits/config";
import { REGISTRY_NAME } from "../../src/worker/registry/registry-do";
import {
  api,
  countAlarmCalls,
  createInbox,
  ingest,
  ingestId,
  recordStatements,
  testEnv,
} from "./helpers";

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await reset();
});

describe("free plan read and CPU budget", () => {
  it("reads settings and counts rows at most once across many ingests", async () => {
    const id = await createInbox();
    await ingestId(id, { body: "warm" });
    const statements = await recordStatements(id);
    for (let i = 0; i < 20; i++) await ingestId(id, { body: `n${i}` });

    const settingsReads = statements.filter((s) => /FROM settings/i.test(s));
    const counts = statements.filter((s) => /COUNT\(/i.test(s));
    expect(settingsReads).toHaveLength(0);
    expect(counts).toHaveLength(0);
    expect(statements.filter((s) => /^INSERT INTO events/.test(s))).toHaveLength(20);
  });

  it("does not ask for the alarm on every ingest", async () => {
    const id = await createInbox();
    await ingestId(id, { body: "first" });
    const calls = await countAlarmCalls(id);
    for (let i = 0; i < 10; i++) await ingestId(id, { body: `n${i}` });
    expect(calls).toEqual({ getAlarm: 0, setAlarm: 0, deleteAlarm: 0 });
  });

  it("serves fresh settings after a write", async () => {
    const id = await createInbox();
    await ingestId(id, { body: "warm" });
    await api(`/api/inboxes/${id}`, { method: "PATCH", json: { name: "Renamed" } });
    await api(`/api/inboxes/${id}/response`, { method: "PATCH", json: { status: 201 } });
    expect((await ingest(id, { body: "x" })).status).toBe(201);
    const meta = (await (await api(`/api/inboxes/${id}`)).json()) as { inbox: { name: string } };
    expect(meta.inbox.name).toBe("Renamed");
  });
});

describe("registry reporting", () => {
  async function listedCount(id: string): Promise<number | undefined> {
    const res = (await (await api("/api/inboxes")).json()) as {
      inboxes: Array<{ id: string; approxCount: number }>;
    };
    return res.inboxes.find((i) => i.id === id)?.approxCount;
  }

  it("reports at most once per minute per inbox", async () => {
    const id = await createInbox();
    const reports: number[] = [];
    await runInDurableObject(testEnv.REGISTRY_DO.getByName(REGISTRY_NAME), (_instance, state) => {
      const sql = state.storage.sql;
      const exec = sql.exec.bind(sql);
      sql.exec = ((query: string, ...bindings: unknown[]) => {
        if (/^UPDATE inboxes SET last_event_at/.test(query)) reports.push(Number(bindings[1]));
        return exec(query, ...bindings);
      }) as typeof sql.exec;
    });
    for (let i = 0; i < 5; i++) await ingestId(id, { body: String(i) });
    await vi.waitFor(() => expect(reports.length).toBeGreaterThan(0));
    expect(reports).toHaveLength(1);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61_000);
    await ingestId(id, { body: "later" });
    await vi.waitFor(() => expect(reports).toHaveLength(2));
    expect(reports[1]).toBe(6);
    expect(await listedCount(id)).toBe(6);
  });
});

describe("daily cleanup alarm", () => {
  function seedEvent(id: string, ageMs: number) {
    const arrivedAt = Date.now() - ageMs;
    return runInDurableObject(testEnv.INBOX_DO.getByName(id), (_i, state) => {
      state.storage.sql.exec(
        "INSERT INTO events (id, arrived_at, method, path, query, content_type, headers, body, body_encoding, original_size, truncated) VALUES (?, ?, 'GET', '/', '', NULL, '{}', '', 'text', 0, 0)",
        `${arrivedAt.toString(36).padStart(10, "0")}-0000`,
        arrivedAt,
      );
    });
  }

  async function ids(id: string): Promise<string[]> {
    const page = (await (await api(`/api/inboxes/${id}/events?limit=200`)).json()) as {
      events: Array<{ id: string }>;
    };
    return page.events.map((e) => e.id);
  }

  it("deletes events older than the retention, keeps the rest, and reschedules while events remain", async () => {
    const id = await createInbox();
    const stub = testEnv.INBOX_DO.getByName(id);
    const fresh = await ingestId(id, { body: "fresh" });
    await seedEvent(id, 10 * DAY_MS);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + DAY_MS + 1000);
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await ids(id)).toEqual([fresh]);
    const next = await runInDurableObject(stub, (_i, state) => state.storage.getAlarm());
    expect(next).toBeGreaterThan(Date.now());

    // Running it again changes nothing.
    vi.setSystemTime(Date.now() + DAY_MS + 1000);
    await runDurableObjectAlarm(stub);
    expect(await ids(id)).toEqual([fresh]);
  });

  it("trims to the cap and stops rescheduling once the inbox is empty", async () => {
    const id = await createInbox();
    const stub = testEnv.INBOX_DO.getByName(id);
    const cap = getQuotaLimits(testEnv).maxEventsPerInbox;
    await ingestId(id, { body: "first" });
    await runInDurableObject(stub, (_i, state) => {
      for (let i = 0; i < cap + 30; i++) {
        state.storage.sql.exec(
          "INSERT INTO events (id, arrived_at, method, path, query, content_type, headers, body, body_encoding, original_size, truncated) VALUES (?, ?, 'GET', '/', '', NULL, '{}', '', 'text', 0, 0)",
          `zzzzzzzzzz-${i.toString(36).padStart(4, "0")}`,
          Date.now(),
        );
      }
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + DAY_MS + 1000);
    await runDurableObjectAlarm(stub);
    expect(await ids(id)).toHaveLength(cap);

    await api(`/api/inboxes/${id}/events`, { method: "DELETE" });
    const alarm = await runInDurableObject(stub, (_i, state) => state.storage.getAlarm());
    expect(alarm).toBeNull();
  });

  it("does nothing when it fires before the cleanup is due", async () => {
    const id = await createInbox();
    const stub = testEnv.INBOX_DO.getByName(id);
    await ingestId(id, { body: "fresh" });
    await seedEvent(id, 10 * DAY_MS);
    await runDurableObjectAlarm(stub);
    expect(await ids(id)).toHaveLength(2);
  });
});
