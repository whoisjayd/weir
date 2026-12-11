import { reset } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { LIMITS } from "../../src/shared/constants";
import { api, createInbox, ingest } from "./helpers";

afterEach(() => reset());

describe("inbox cap", () => {
  it("answers 409 limit_reached after 20 inboxes and frees a slot on delete", async () => {
    const ids: string[] = [];
    for (let i = 0; i < LIMITS.maxInboxes; i++) ids.push(await createInbox(`Inbox-${i}`));
    const overflow = await api("/api/inboxes", { method: "POST", json: { name: "Overflow" } });
    expect(overflow.status).toBe(409);
    expect(((await overflow.json()) as { code: string }).code).toBe("limit_reached");

    await api(`/api/inboxes/${ids[0]}`, { method: "DELETE" });
    expect((await api("/api/inboxes", { method: "POST", json: {} })).status).toBe(201);
  });

  it("lists inboxes with the limits", async () => {
    await createInbox("One");
    const body = (await (await api("/api/inboxes")).json()) as {
      inboxes: Array<{ name: string }>;
      limits: { maxInboxes: number; ingestRateLimitPerMin: number };
    };
    expect(body.inboxes.map((i) => i.name)).toEqual(["One"]);
    expect(body.limits).toMatchObject({ maxInboxes: 20, ingestRateLimitPerMin: 120 });
  });
});

describe("ingest rate limit", () => {
  it("answers 429 with Retry-After after 120 requests in a minute", async () => {
    const id = await createInbox();
    for (let i = 0; i < LIMITS.ingestPerMinute; i++) {
      expect((await ingest(id, { method: "GET" })).status).toBe(200);
    }
    const limited = await ingest(id, { method: "GET" });
    expect(limited.status).toBe(429);
    const body = (await limited.json()) as { code: string; retryAfter: number };
    expect(body.code).toBe("rate_limited");
    expect(body.retryAfter).toBeGreaterThan(0);
    expect(limited.headers.get("retry-after")).toBe(String(body.retryAfter));
    expect(limited.headers.get("access-control-allow-origin")).toBe("*");
  });
});
