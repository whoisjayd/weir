import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { EXIT, run } from "../dist/lib.js";
import { ANSI, makeIo } from "./helpers.mjs";
import { makeEvent, startMock } from "./mock-server.mjs";

const INBOX = "ibx1.sig";
let mock;
before(async () => {
  mock = await startMock();
});
after(() => mock.close());
beforeEach(() => {
  mock.state.events = { [INBOX]: [] };
  mock.state.wsClose = undefined;
  mock.state.wsToken = undefined;
  mock.sockets.length = 0;
  mock.wsMessages.length = 0;
  mock.requests.length = 0;
});

async function waitFor(predicate, what, timeoutMs = 5000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** Server side authenticated AND the client has processed "ready". */
const up = (t) => async () => {
  await waitFor(() => mock.sockets.some((s) => s.authed && s.ws.readyState === 1), "socket ready");
  await waitFor(() => t.err().includes("Listening on"), "client ready");
};
const connected = () => mock.sockets.some((s) => s.authed && s.ws.readyState === 1);
const lines = (t) => t.out().split("\n").filter(Boolean);
const ev = (n) => makeEvent(n, { arrivedAt: Date.now() + n * 1000 });

function start(args, opts = {}) {
  const t = makeIo({ env: { WEIR_URL: mock.url, WEIR_TOKEN: mock.state.token }, ...opts });
  const done = run(args, t.io);
  return { t, done };
}

test("tail authenticates with the first message, announces ready, and streams events", async () => {
  const { t, done } = start(["tail", INBOX, "--json"]);
  await up(t)();
  assert.deepEqual(mock.wsMessages[0], { type: "auth", token: mock.state.token });
  assert.match(t.err(), /Listening on ibx1\.sig/);

  mock.ingest(INBOX, ev(1));
  mock.ingest(INBOX, ev(2));
  mock.broadcast(INBOX, { type: "cleared" });
  await waitFor(() => lines(t).length === 3, "three lines");

  const out = lines(t).map((l) => JSON.parse(l));
  assert.deepEqual(
    out.map((o) => o.type),
    ["event", "event", "cleared"],
  );
  assert.equal(out[0].event.id, "evt0001");
  assert.equal(out[0].event.body, undefined, "live summaries carry no body");
  t.controller.abort();
  assert.equal(await done, EXIT.interrupted);
  await waitFor(() => mock.sockets[0].ws.readyState === 3, "socket closed on shutdown");
  assert.equal(ANSI.test(t.out() + t.err()), false);
  t.cleanup();
});

test("tail --plain and the human format; cleared goes to stderr", async () => {
  const plain = start(["tail", INBOX, "--plain"]);
  const human = start(["tail", INBOX], { columns: 60 });
  await up(plain.t)();
  await up(human.t)();
  mock.ingest(INBOX, ev(1));
  mock.broadcast(INBOX, { type: "cleared" });
  await waitFor(() => lines(plain.t).length === 1 && lines(human.t).length === 1, "output");

  const cols = lines(plain.t)[0].split("\t");
  assert.equal(cols[0], "evt0001");
  assert.equal(cols[2], "POST");
  assert.equal(cols[3], "/hook/1");
  assert.match(lines(human.t)[0], /POST\s+\/hook\/1\s+12 B\s+evt0001$/);
  assert.ok([...lines(human.t)[0]].length <= 60);
  await waitFor(() => /Inbox cleared/.test(human.t.err()), "cleared notice");
  assert.equal(lines(plain.t).length, 1, "cleared adds nothing to plain stdout");
  for (const x of [plain, human]) x.t.controller.abort();
  await Promise.all([plain.done, human.done]);
  plain.t.cleanup();
  human.t.cleanup();
});

test("-q silences the status lines", async () => {
  const { t, done } = start(["tail", INBOX, "-q"]);
  await waitFor(connected, "ready");
  t.controller.abort();
  await done;
  assert.equal(t.err(), "");
  t.cleanup();
});

test("reconnects after a drop, recovers missed events in order, without duplicates", async () => {
  const { t, done } = start(["tail", INBOX, "--plain"]);
  await up(t)();
  mock.ingest(INBOX, ev(1));
  mock.ingest(INBOX, ev(2));
  await waitFor(() => lines(t).length === 2, "two live events");

  mock.dropSockets();
  // Arrive while disconnected (server stores them; nobody is listening).
  mock.state.events[INBOX].push(ev(3), ev(4));
  await waitFor(() => lines(t).length === 4, "recovered events", 8000);
  assert.match(t.err(), /Disconnected\. Reconnecting in 1\.1s/);
  assert.match(t.err(), /Recovered 2 events/);

  mock.ingest(INBOX, ev(5)); // live again; also visible to any list call
  await waitFor(() => lines(t).length === 5, "live event after recovery");
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(
    lines(t).map((l) => l.split("\t")[0]),
    ["evt0001", "evt0002", "evt0003", "evt0004", "evt0005"],
  );
  t.controller.abort();
  await done;
  t.cleanup();
});

test("events that arrive before any live event are recovered after a drop", async () => {
  const { t, done } = start(["tail", INBOX, "--plain"]);
  await up(t)();
  mock.dropSockets();
  mock.state.events[INBOX].push(ev(1));
  await waitFor(() => lines(t).length === 1, "recovered event", 8000);
  assert.equal(lines(t)[0].split("\t")[0], "evt0001");
  t.controller.abort();
  await done;
  t.cleanup();
});

test("an event delivered both by catch-up and by the socket is printed once", async () => {
  const { t, done } = start(["tail", INBOX, "--plain"]);
  await up(t)();
  mock.ingest(INBOX, ev(1));
  await waitFor(() => lines(t).length === 1, "first event");
  mock.dropSockets();
  const racing = ev(2);
  mock.state.events[INBOX].push(racing);
  await waitFor(() => lines(t).length === 2, "recovery", 8000);
  mock.broadcast(INBOX, { type: "event", event: { ...racing } });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(lines(t).length, 2);
  t.controller.abort();
  await done;
  t.cleanup();
});

test("close 4401 exits 3 without reconnecting", async () => {
  mock.state.wsToken = "something-else";
  const { t, done } = start(["tail", INBOX]);
  assert.equal(await done, EXIT.auth);
  assert.match(t.err(), /weir login/);
  assert.equal(mock.sockets.length, 1);
  t.cleanup();
});

test("close 4410 (inbox deleted) exits 5 and 4400 exits 1, neither reconnects", async () => {
  mock.state.wsClose = 4410;
  const a = start(["tail", INBOX]);
  assert.equal(await a.done, EXIT.notFound);
  assert.match(a.t.err(), /deleted/);
  assert.equal(mock.sockets.length, 1);

  mock.sockets.length = 0;
  mock.state.wsClose = 4400;
  const b = start(["tail", INBOX]);
  assert.equal(await b.done, EXIT.unexpected);
  assert.equal(mock.sockets.length, 1);
  a.t.cleanup();
  b.t.cleanup();
});

test("tail on an unknown inbox fails fast with exit 5 before opening a socket", async () => {
  const { t, done } = start(["tail", "missing"]);
  assert.equal(await done, EXIT.notFound);
  assert.equal(mock.sockets.length, 0);
  t.cleanup();
});
