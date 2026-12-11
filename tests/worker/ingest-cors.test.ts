import { reset, SELF } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { countEvents, createInbox, ingest, ORIGIN } from "./helpers";

afterEach(() => reset());

describe("CORS and preflight", () => {
  it("answers OPTIONS with permissive CORS headers and stores nothing", async () => {
    const id = await createInbox();
    const res = await SELF.fetch(`${ORIGIN}/i/${id}/hook`, {
      method: "OPTIONS",
      headers: {
        origin: "https://app.example.com",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type, x-custom",
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-methods")).toBe("*");
    expect(res.headers.get("access-control-allow-headers")).toBe("*");
    expect(Number(res.headers.get("access-control-max-age"))).toBeGreaterThan(0);
    expect(await countEvents(id)).toBe(0);
  });

  it("does not answer preflight for forged ids", async () => {
    const res = await SELF.fetch(`${ORIGIN}/i/aaaaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbb`, {
      method: "OPTIONS",
    });
    expect(res.status).toBe(404);
  });

  it("adds CORS headers to normal ingest responses", async () => {
    const id = await createInbox();
    const res = await ingest(id, { body: "x", headers: { origin: "https://app.example.com" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-expose-headers")?.toLowerCase()).toContain(
      "x-weir-event-id",
    );
  });
});
