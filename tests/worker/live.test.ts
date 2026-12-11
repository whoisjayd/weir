import {
  evictDurableObject,
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
  SELF,
} from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIVE } from "../../src/shared/constants";
import type { LiveServerMessage } from "../../src/shared/contract";
import { api, countAlarmCalls, createInbox, ingest, ORIGIN, TOKEN, testEnv } from "./helpers";

afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

interface Socket {
  ws: WebSocket;
  messages: LiveServerMessage[];
  raw: string[];
  closed: Promise<{ code: number; reason: string }>;
}

async function connect(inboxId: string): Promise<Socket> {
  const res = await SELF.fetch(`${ORIGIN}/ws/${inboxId}`, { headers: { upgrade: "websocket" } });
  expect(res.status).toBe(101);
  const ws = res.webSocket as WebSocket;
  ws.accept();
  const messages: LiveServerMessage[] = [];
  const raw: string[] = [];
  ws.addEventListener("message", (e) => {
    raw.push(String(e.data));
    if (String(e.data) !== LIVE.pongMessage) messages.push(JSON.parse(String(e.data)));
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    ws.addEventListener("close", (e) => resolve({ code: e.code, reason: e.reason })),
  );
  return { ws, messages, raw, closed };
}

async function authed(inboxId: string): Promise<Socket> {
  const socket = await connect(inboxId);
  socket.ws.send(JSON.stringify({ type: "auth", token: TOKEN }));
  await vi.waitFor(() => expect(socket.messages).toEqual([{ type: "ready" }]));
  return socket;
}

const bytes = (s: string) => new TextEncoder().encode(s).byteLength;

describe("live feed protocol", () => {
  it("answers a valid auth with ready, then streams events and cleared", async () => {
    const id = await createInbox();
    const socket = await authed(id);
    const idle = await connect(id);

    const res = await ingest(
      id,
      { body: "hi", headers: { "content-type": "text/plain" } },
      "/live?x=1",
    );
    const eventId = res.headers.get("x-weir-event-id");
    await vi.waitFor(() => expect(socket.messages).toHaveLength(2));
    expect(socket.messages[1]).toMatchObject({
      type: "event",
      event: {
        id: eventId,
        method: "POST",
        path: "/live",
        query: "x=1",
        contentType: "text/plain",
      },
    });

    await api(`/api/inboxes/${id}/events`, { method: "DELETE" });
    await vi.waitFor(() => expect(socket.messages.at(-1)).toEqual({ type: "cleared" }));
    expect(idle.messages).toEqual([]);
    socket.ws.close();
    idle.ws.close();
  });

  it("answers the ping text with pong without waking the handler", async () => {
    const id = await createInbox();
    const socket = await authed(id);
    socket.ws.send(LIVE.pingMessage);
    await vi.waitFor(() => expect(socket.raw).toContain(LIVE.pongMessage));
    socket.ws.close();
  });

  const closeCases: Array<[string, (ws: WebSocket) => void, number]> = [
    ["a wrong token", (ws) => ws.send(JSON.stringify({ type: "auth", token: "nope" })), 4401],
    ["a missing token", (ws) => ws.send(JSON.stringify({ type: "auth" })), 4401],
    ["a non-string token", (ws) => ws.send(JSON.stringify({ type: "auth", token: 5 })), 4401],
    ["invalid JSON", (ws) => ws.send("hello"), 4400],
    ["a JSON array", (ws) => ws.send("[1]"), 4400],
    ["a message that is not auth", (ws) => ws.send(JSON.stringify({ type: "hello" })), 4400],
    ["a binary frame", (ws) => ws.send(new TextEncoder().encode("{}")), 4400],
  ];
  for (const [label, act, code] of closeCases) {
    it(`closes with ${code} on ${label}`, async () => {
      const id = await createInbox();
      const socket = await connect(id);
      act(socket.ws);
      const closed = await socket.closed;
      expect(closed.code).toBe(code);
      expect(bytes(closed.reason)).toBeLessThanOrEqual(123);
    });
  }

  it("closes an authenticated client with 4400 on binary or non-JSON frames", async () => {
    const id = await createInbox();
    const socket = await authed(id);
    socket.ws.send(new Uint8Array([1, 2, 3]));
    expect((await socket.closed).code).toBe(4400);
  });

  it("closes with 4401 when auth arrives after the window", async () => {
    const id = await createInbox();
    const socket = await connect(id);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + LIVE.authWindowMs + 1);
    socket.ws.send(JSON.stringify({ type: "auth", token: TOKEN }));
    expect((await socket.closed).code).toBe(4401);
  });

  it("closes silent sockets with 4401 from the alarm, without any client message", async () => {
    const id = await createInbox();
    const stub = testEnv.INBOX_DO.getByName(id);
    const calls = await countAlarmCalls(id);
    const silent = await connect(id);
    const second = await connect(id);
    const good = await authed(id);

    // One alarm covers every socket; later sockets do not move it.
    expect(calls.setAlarm).toBe(1);
    const alarmAt = await runInDurableObject(stub, (_i, state) => state.storage.getAlarm());
    expect(alarmAt).toBeGreaterThan(Date.now());
    expect(alarmAt).toBeLessThanOrEqual(Date.now() + LIVE.authWindowMs);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + LIVE.authWindowMs + 1);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await silent.closed).code).toBe(4401);
    expect((await second.closed).code).toBe(4401);

    // The authenticated socket survives and nothing is left scheduled for it.
    expect(good.messages).toEqual([{ type: "ready" }]);
    expect(await runInDurableObject(stub, (_i, state) => state.storage.getAlarm())).toBeNull();
    good.ws.close();
  });

  it("keeps the daily cleanup scheduled while handling the auth deadline", async () => {
    const id = await createInbox();
    const stub = testEnv.INBOX_DO.getByName(id);
    await ingest(id, { body: "x" });
    const daily = await runInDurableObject(stub, (_i, state) => state.storage.getAlarm());
    await connect(id);
    const sooner = await runInDurableObject(stub, (_i, state) => state.storage.getAlarm());
    expect(sooner).toBeLessThan(daily as number);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + LIVE.authWindowMs + 1);
    await runDurableObjectAlarm(stub);
    const after = await runInDurableObject(stub, (_i, state) => state.storage.getAlarm());
    expect(after).toBe(daily);
  });

  it("keeps authentication across hibernation", async () => {
    const id = await createInbox();
    const stub = testEnv.INBOX_DO.getByName(id);
    const socket = await authed(id);
    const idle = await connect(id);
    await evictDurableObject(stub, { webSockets: "hibernate" });

    const res = await ingest(id, { body: "after" }, "/woke");
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(socket.messages.at(-1)).toMatchObject({ type: "event" }));
    expect(idle.messages).toEqual([]);
    socket.ws.close();
    idle.ws.close();
  });

  it("closes sockets with 4410 when the inbox is deleted, and for later connections", async () => {
    const id = await createInbox();
    const socket = await authed(id);
    expect((await api(`/api/inboxes/${id}`, { method: "DELETE" })).status).toBe(200);
    expect((await socket.closed).code).toBe(4410);

    const late = await connect(id);
    expect((await late.closed).code).toBe(4410);
  });

  it("answers non-upgrade requests with 426 and forged ids with 404", async () => {
    const id = await createInbox();
    expect((await SELF.fetch(`${ORIGIN}/ws/${id}`)).status).toBe(426);
    const forged = await SELF.fetch(`${ORIGIN}/ws/aaaaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbb`, {
      headers: { upgrade: "websocket" },
    });
    expect(forged.status).toBe(404);
  });

  it("answers a client close frame without error", async () => {
    const id = await createInbox();
    const socket = await authed(id);
    socket.ws.close(1000, "bye");
    expect((await socket.closed).code).toBeGreaterThanOrEqual(1000);
  });
});
