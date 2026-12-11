import { reset } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../../src/shared/constants";
import type { ReplayRecord } from "../../src/shared/contract";
import { api, createInbox, ingestId } from "./helpers";

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

async function replay(inboxId: string, eventId: string, targetUrl: string): Promise<Response> {
  return api(`/api/inboxes/${inboxId}/events/${eventId}/replay`, {
    method: "POST",
    json: { targetUrl },
  });
}

async function setup() {
  const id = await createInbox();
  const eventId = await ingestId(id, {
    headers: {
      "content-type": "application/json",
      "x-webhook-id": "wh_1",
      "x-forwarded-for": "9.9.9.9",
    },
    body: JSON.stringify({ event: "invoice.paid" }),
  });
  return { id, eventId };
}

describe("replay", () => {
  it("rejects blocked and malformed targets with 400 invalid_target and sends nothing", async () => {
    const { id, eventId } = await setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    for (const target of [
      "http://localhost:8787/steal",
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
      "https://weir.test/i/other",
      "https://user:pass@hooks.example.org/hook",
      "ftp://example.org/x",
      "not a url",
    ]) {
      const res = await replay(id, eventId, target);
      expect(res.status, target).toBe(400);
      expect(((await res.json()) as { code: string }).code).toBe("invalid_target");
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("requires a string targetUrl", async () => {
    const { id, eventId } = await setup();
    const res = await api(`/api/inboxes/${id}/events/${eventId}/replay`, {
      method: "POST",
      json: {},
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("invalid_request");
  });

  it("never follows redirects and records status, duration and snippet", async () => {
    const { id, eventId } = await setup();
    const seen: RequestInit[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      seen.push(init ?? {});
      return new Response("Redirecting...", {
        status: 302,
        headers: { location: "https://evil.example.org/" },
      });
    });
    const res = await replay(id, eventId, "https://receiver.example.org/webhook");
    expect(res.status).toBe(200);
    const { replay: record } = (await res.json()) as { replay: ReplayRecord };
    expect(record).toMatchObject({
      eventId,
      status: 302,
      error: null,
      targetUrl: "https://receiver.example.org/webhook",
    });
    expect(record.responseSnippet).toContain("Redirecting...");
    expect(record.durationMs).toBeGreaterThanOrEqual(0);
    expect(seen[0]?.redirect).toBe("manual");
    const sent = new Headers(seen[0]?.headers);
    expect(sent.get("x-webhook-id")).toBe("wh_1");
    expect(sent.get("x-forwarded-for")).toBeNull();

    const detail = (await (await api(`/api/inboxes/${id}/events/${eventId}`)).json()) as {
      replays: ReplayRecord[];
    };
    expect(detail.replays).toEqual([record]);
  });

  it("answers 200 with an error record when the target fails or times out", async () => {
    const { id, eventId } = await setup();
    const failures = [
      [new Error("Network connection lost."), "Network connection lost."],
      [new DOMException("The operation timed out.", "TimeoutError"), `${LIMITS.replayTimeoutMs}`],
    ] as const;
    for (const [failure, expected] of failures) {
      vi.spyOn(globalThis, "fetch").mockRejectedValue(failure);
      const res = await replay(id, eventId, "https://receiver.example.org/webhook");
      expect(res.status).toBe(200);
      const { replay: record } = (await res.json()) as { replay: ReplayRecord };
      expect(record.status).toBeNull();
      expect(record.error).toContain(expected);
      expect(record.responseSnippet).toBe("");
    }
  });

  it("keeps a 2 KB snippet and stops reading endless responses", async () => {
    const { id, eventId } = await setup();
    let chunks = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunks++;
        controller.enqueue(new Uint8Array(1024).fill(65));
      },
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(endless, { status: 200 }));
    const res = await replay(id, eventId, "https://receiver.example.org/webhook");
    const { replay: record } = (await res.json()) as { replay: ReplayRecord };
    expect(record.status).toBe(200);
    expect(record.responseSnippet.startsWith("A".repeat(LIMITS.replaySnippetBytes))).toBe(true);
    expect(record.responseSnippet.length).toBeLessThan(LIMITS.replaySnippetBytes + 64);
    expect(chunks).toBeLessThan(50);
  });

  it("answers 404 for an unknown event and 429 with Retry-After beyond the rate limit", async () => {
    const { id, eventId } = await setup();
    expect((await replay(id, "nope", "https://receiver.example.org/x")).status).toBe(404);

    // The 404 above already used one slot of the window.
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));
    for (let i = 0; i < LIMITS.replayPerMinute - 1; i++) {
      expect((await replay(id, eventId, "https://receiver.example.org/x")).status).toBe(200);
    }
    const limited = await replay(id, eventId, "https://receiver.example.org/x");
    expect(limited.status).toBe(429);
    const body = (await limited.json()) as { code: string; retryAfter: number };
    expect(body.code).toBe("rate_limited");
    expect(limited.headers.get("retry-after")).toBe(String(body.retryAfter));
    expect(body.retryAfter).toBeGreaterThan(0);
  });
});
