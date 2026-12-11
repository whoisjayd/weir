import { reset, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { api, createInbox, ingest, testEnv } from "./helpers";

afterEach(() => reset());

async function setResponse(id: string, json: unknown): Promise<Response> {
  return api(`/api/inboxes/${id}/response`, { method: "PATCH", json });
}

describe("custom response validation", () => {
  const valid: unknown[] = [
    { status: 200, contentType: "application/json", body: "{}" },
    { status: 202, contentType: "application/xml", body: "<ack/>" },
    { status: 201, contentType: "text/plain; charset=utf-8", body: "ok" },
    { status: 204 },
    { status: 599, contentType: "text/html", body: null },
    { status: 200, contentType: "application/vnd.api+json", body: "é".repeat(2048) },
  ];
  const invalid: Array<[string, unknown]> = [
    ["status below 200", { status: 100 }],
    ["status 199", { status: 199 }],
    ["status above 599", { status: 600 }],
    ["fractional status", { status: 200.5 }],
    ["string status", { status: "200" }],
    ["null status", { status: null }],
    ["CRLF in content type", { contentType: "text/plain\r\nx-evil: 1" }],
    ["newline in content type", { contentType: "text/plain\nfoo" }],
    ["NUL in content type", { contentType: "text/plain\u0000" }],
    ["not a media type", { contentType: "notamediatype" }],
    ["empty content type", { contentType: "" }],
    ["content type with spaces", { contentType: "text / plain" }],
    ["content type too long", { contentType: `text/${"a".repeat(200)}` }],
    ["non-string content type", { contentType: 5 }],
    ["body over 4096 bytes", { body: "a".repeat(4097) }],
    ["body over 4096 bytes (multi-byte)", { body: "é".repeat(2049) }],
    ["non-string body", { body: 12 }],
    ["object body", { body: { a: 1 } }],
  ];

  for (const input of valid) {
    it(`accepts ${JSON.stringify(input).slice(0, 60)}`, async () => {
      const id = await createInbox();
      const res = await setResponse(id, input);
      expect(res.status).toBe(200);
      const { response } = (await res.json()) as { response: Record<string, unknown> };
      expect(Object.keys(response).sort()).toEqual(["body", "contentType", "status"]);
    });
  }

  for (const [label, input] of invalid) {
    it(`rejects ${label} with 400 invalid_request`, async () => {
      const id = await createInbox();
      const res = await setResponse(id, input);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { code: string }).code).toBe("invalid_request");
      // A rejected update changes nothing.
      expect((await ingest(id, { body: "x" })).status).toBe(200);
    });
  }

  it("rejects non-object and malformed JSON bodies", async () => {
    const id = await createInbox();
    for (const body of ["[1]", "null", '"text"', "{oops"]) {
      const res = await api(`/api/inboxes/${id}/response`, {
        method: "PATCH",
        body,
        headers: { "content-type": "application/json" },
      });
      expect(res.status, body).toBe(400);
    }
  });

  it("sends no body for 204, 205 and 304", async () => {
    const id = await createInbox();
    for (const status of [204, 205, 304]) {
      await setResponse(id, { status, body: "never sent" });
      const res = await ingest(id, { body: "x" });
      expect(res.status).toBe(status);
      expect(await res.text()).toBe("");
      expect(res.headers.get("x-weir-event-id")).toBeTruthy();
    }
  });

  it("answers with a JSON ack and the event id header by default", async () => {
    const id = await createInbox();
    const res = await ingest(id, { body: "x" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const eventId = res.headers.get("x-weir-event-id");
    expect(await res.json()).toEqual({ ok: true, eventId });
  });

  it("never fails ingest because of bad stored settings", async () => {
    const id = await createInbox();
    await runInDurableObject(testEnv.INBOX_DO.getByName(id), (_i, state) => {
      const sql = state.storage.sql;
      for (const [key, value] of [
        ["response_status", "100"],
        ["response_content_type", "text/plain\r\nx-evil: 1"],
        ["response_body", "a".repeat(10_000)],
      ] as const) {
        sql.exec("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", key, value);
      }
    });
    const res = await ingest(id, { body: "x" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("x-evil")).toBeNull();
    const meta = (await (await api(`/api/inboxes/${id}`)).json()) as {
      inbox: { response: { status: number } };
    };
    expect(meta.inbox.response.status).toBe(200);
  });
});
