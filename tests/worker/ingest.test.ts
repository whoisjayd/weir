import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { LIMITS } from "../../src/shared/constants";
import type { WebhookEvent } from "../../src/shared/contract";
import { base64ToUint8Array } from "../../src/worker/ingest/ingest";
import { api, createInbox, ingest, ingestId, testEnv } from "./helpers";

afterEach(() => reset());

async function eventOf(inboxId: string, eventId: string): Promise<WebhookEvent> {
  const res = await api(`/api/inboxes/${inboxId}/events/${eventId}`);
  return ((await res.json()) as { event: WebhookEvent }).event;
}

describe("ingest capture", () => {
  it("stores method, subpath, query and sanitised headers, and never parses the body", async () => {
    const id = await createInbox();
    const eventId = await ingestId(
      id,
      {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "x-custom-header": "Value123",
          "cf-connecting-ip": "1.2.3.4",
          "x-forwarded-for": "5.6.7.8",
          "x-real-ip": "9.10.11.12",
          "x-weir-internal-anything": "spoof",
        },
        body: "{not-valid-json",
      },
      "/stripe/webhook?attempt=2&mode=test",
    );
    const event = await eventOf(id, eventId);
    expect(event).toMatchObject({
      method: "PUT",
      path: "/stripe/webhook",
      query: "attempt=2&mode=test",
      body: "{not-valid-json",
      bodyEncoding: "text",
      truncated: false,
      contentType: "application/json",
    });
    expect(event.headers["x-custom-header"]).toBe("Value123");
    for (const dropped of [
      "cf-connecting-ip",
      "x-forwarded-for",
      "x-real-ip",
      "x-weir-internal-anything",
    ]) {
      expect(event.headers[dropped], dropped).toBeUndefined();
    }
  });

  it("stores binary bodies as base64", async () => {
    const id = await createInbox();
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
    const eventId = await ingestId(id, { headers: { "content-type": "image/png" }, body: bytes });
    const event = await eventOf(id, eventId);
    expect(event.bodyEncoding).toBe("base64");
    expect(event.originalSize).toBe(6);
    expect(base64ToUint8Array(event.body)).toEqual(bytes);
  });

  it("captures GET and bodyless requests", async () => {
    const id = await createInbox();
    const eventId = await ingestId(id, { method: "GET" }, "?ping=1");
    expect(await eventOf(id, eventId)).toMatchObject({ method: "GET", body: "", originalSize: 0 });
  });

  it("truncates bodies over 256 KB and records the original size", async () => {
    const id = await createInbox();
    const size = LIMITS.maxBodyBytes + 1024;
    const eventId = await ingestId(id, {
      headers: { "content-type": "text/plain" },
      body: "A".repeat(size),
    });
    const event = await eventOf(id, eventId);
    expect(event).toMatchObject({ truncated: true, originalSize: size });
    expect(event.body.length).toBe(LIMITS.maxBodyBytes);
  });

  it("truncates chunked bodies without a content length", async () => {
    const id = await createInbox();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(LIMITS.maxBodyBytes).fill(65));
        controller.enqueue(new Uint8Array(500).fill(66));
        controller.close();
      },
    });
    const eventId = await ingestId(id, { headers: { "content-type": "text/plain" }, body: stream });
    const event = await eventOf(id, eventId);
    expect(event).toMatchObject({ truncated: true, originalSize: LIMITS.maxBodyBytes + 500 });
    expect(event.body).toBe("A".repeat(LIMITS.maxBodyBytes));
  });

  it("stops counting huge chunked bodies instead of reading them to the end", async () => {
    const id = await createInbox();
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(64 * 1024));
      },
    });
    const res = await ingest(id, { body: endless, headers: { "content-type": "text/plain" } });
    expect(res.status).toBe(200);
    const event = await eventOf(id, res.headers.get("x-weir-event-id") as string);
    expect(event.truncated).toBe(true);
    expect(event.originalSize).toBeGreaterThanOrEqual(LIMITS.maxBodyBytes * 32);
    expect(pulled).toBeLessThan(400);
  });

  it("does not parse request bodies", async () => {
    const id = await createInbox();
    const parse = JSON.parse;
    let parsedBody = false;
    JSON.parse = ((text: string, ...rest: []) => {
      if (text.includes("MARKER-BODY")) parsedBody = true;
      return parse(text, ...rest);
    }) as typeof JSON.parse;
    try {
      await runInDurableObject(testEnv.INBOX_DO.getByName(id), () => {});
      await ingestId(id, {
        headers: { "content-type": "application/json" },
        body: '{"a":"MARKER-BODY"}',
      });
    } finally {
      JSON.parse = parse;
    }
    expect(parsedBody).toBe(false);
  });
});
