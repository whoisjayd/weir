import { reset, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/worker/index";
import type { Env } from "../../src/worker/types";
import { api, authHeaders, createInbox, ingest, ingestId, ORIGIN, TOKEN, testEnv } from "./helpers";

const SECRETS = [
  "s3cr3t-body-value",
  "s3cr3t-header-value",
  "s3cr3t-query-value",
  "s3cr3t-path-segment",
  "s3cr3t-wrong-token",
  "s3cr3t-error-text",
  "s3cr3t-target-host",
  "s3cr3t-json-field",
  TOKEN,
];

let lines: string[] = [];

beforeEach(() => {
  lines = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    });
  }
});

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

describe("structured logging", () => {
  it("writes one JSON line per request with ids, status and route only", async () => {
    const id = await createInbox();
    lines.length = 0;
    await ingest(id, { body: "x" });
    await api("/api/inboxes");
    const parsed = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(parsed.map((p) => p.route)).toEqual(["ingest", "api"]);
    expect(parsed[0]).toMatchObject({
      app: "weir",
      level: "info",
      status: 200,
      inbox: id.slice(0, 8),
    });
    for (const p of parsed) {
      expect(
        Object.keys(p).every((k) =>
          ["app", "level", "route", "status", "inbox", "code", "error", "closeCode"].includes(k),
        ),
      ).toBe(true);
    }
  });

  it("never logs bodies, headers, queries, paths, tokens or error text", async () => {
    const id = await createInbox();
    const eventId = await ingestId(
      id,
      {
        method: "POST",
        body: SECRETS[0],
        headers: { "x-api-key": SECRETS[1] as string, authorization: `Bearer ${SECRETS[1]}` },
      },
      `/${SECRETS[3]}?k=${SECRETS[2]}`,
    );

    // ingest: forged id, malformed path, rate limit shaped traffic
    await SELF.fetch(`${ORIGIN}/i/${SECRETS[3]}.${SECRETS[3]}`, {
      method: "POST",
      body: SECRETS[0],
    });
    await SELF.fetch(`${ORIGIN}/i/${id}/%${SECRETS[3]}`, { method: "POST", body: SECRETS[0] });

    // api: wrong token, bad JSON carrying a secret, not found paths, replay to a blocked and a failing target
    await api("/api/inboxes", { headers: { authorization: `Bearer ${SECRETS[4]}` } });
    await api(`/api/inboxes/${id}`, {
      method: "PATCH",
      body: `{"name": ${SECRETS[7]}`,
      headers: { "content-type": "application/json" },
    });
    await api(`/api/${SECRETS[3]}`);
    await api(`/api/inboxes/${id}/events/${eventId}/replay`, {
      method: "POST",
      json: { targetUrl: `http://127.0.0.1/${SECRETS[6]}` },
    });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error(SECRETS[5] as string));
    await api(`/api/inboxes/${id}/events/${eventId}/replay`, {
      method: "POST",
      json: { targetUrl: `https://${SECRETS[6]}.example.org/hook` },
    });

    // unexpected internal error with secret text
    const broken = {
      ...testEnv,
      INBOX_DO: {
        getByName: () => {
          throw new Error(SECRETS[5]);
        },
      },
    } as unknown as Env;
    await worker.fetch(
      new Request(`${ORIGIN}/api/inboxes/${id}`, { headers: authHeaders() }),
      broken,
    );
    await worker.fetch(
      new Request(`${ORIGIN}/i/${id}`, { method: "POST", body: SECRETS[0] }),
      broken,
    );

    // live feed: wrong token, then a good one and an event
    const res = await SELF.fetch(`${ORIGIN}/ws/${id}`, { headers: { upgrade: "websocket" } });
    const ws = res.webSocket as WebSocket;
    ws.accept();
    ws.send(JSON.stringify({ type: "auth", token: SECRETS[4] }));
    await new Promise((resolve) => ws.addEventListener("close", resolve));

    expect(lines.length).toBeGreaterThan(8); // positive control: logging is captured at all
    const text = lines.join("\n");
    for (const secret of SECRETS) expect(text, secret).not.toContain(secret);
    for (const line of lines) expect(() => JSON.parse(line), line).not.toThrow();
    expect(text).toContain('"route":"live.close"');
    expect(text).toContain('"code":"internal_error"');
  });
});
