import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { EXIT, forwardHeaders, parseTarget, run, targetUrl } from "../dist/lib.js";
import { makeIo } from "./helpers.mjs";
import { makeEvent, startMock } from "./mock-server.mjs";

const INBOX = "ibx1.sig";
let mock;
let target;
const received = [];

before(async () => {
  mock = await startMock();
  target = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      received.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks),
      });
      if (req.url.startsWith("/redirect")) {
        res.writeHead(302, { location: "/followed" });
        return res.end();
      }
      if (req.url.startsWith("/slow")) return; // never answers
      res.writeHead(req.url.startsWith("/fail") ? 500 : 204);
      res.end();
    });
  });
  await new Promise((r) => target.listen(0, "127.0.0.1", r));
});
after(async () => {
  await mock.close();
  target.closeAllConnections();
  await new Promise((r) => target.close(r));
});
beforeEach(() => {
  mock.state.events = { [INBOX]: [] };
  mock.sockets.length = 0;
  received.length = 0;
});

const base = () => `http://127.0.0.1:${target.address().port}`;
const ev = (n, over = {}) => makeEvent(n, { arrivedAt: Date.now() + n * 1000, ...over });

async function waitFor(predicate, what, timeoutMs = 5000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function session(args, opts) {
  const t = makeIo({ env: { WEIR_URL: mock.url, WEIR_TOKEN: mock.state.token }, ...opts });
  const done = run(["forward", INBOX, ...args], t.io);
  await waitFor(() => t.err().includes("Forwarding"), "forward ready");
  return {
    t,
    done,
    lines: () => t.out().split("\n").filter(Boolean),
    async stop() {
      t.controller.abort();
      return done;
    },
  };
}

test("pure helpers: header filter, target URL, target validation", () => {
  const h = forwardHeaders({
    Host: "weir.example",
    "Content-Length": "5",
    Connection: "close",
    "Transfer-Encoding": "chunked",
    "CF-Connecting-IP": "1.2.3.4",
    "cf-ray": "abc",
    "x-keep": "yes",
    "content-type": "text/plain",
    Authorization: "Bearer upstream",
  });
  assert.deepEqual([...h.keys()].sort(), ["authorization", "content-type", "x-keep"]);

  const to = new URL("http://localhost:3000/hooks/");
  const ev = { path: "/stripe", query: "?a=1&b=2" };
  assert.equal(targetUrl(to, ev, false), "http://localhost:3000/hooks/");
  assert.equal(targetUrl(to, ev, true), "http://localhost:3000/hooks/stripe?a=1&b=2");
  assert.equal(targetUrl(new URL("http://h/x?t=1"), ev, true), "http://h/x/stripe?t=1&a=1&b=2");
  assert.equal(targetUrl(to, { path: "/", query: "" }, true), "http://localhost:3000/hooks/");

  assert.equal(parseTarget("http://localhost:3000").hostname, "localhost");
  assert.throws(() => parseTarget(undefined), /Missing --to/);
  assert.throws(() => parseTarget("ftp://x"), /http or https/);
  assert.throws(() => parseTarget("file:///etc/passwd"), /http or https/);
  assert.throws(() => parseTarget("http://u:p@x"), /credentials/);
});

test("forward without --to is a usage error (exit 2)", async () => {
  const t = makeIo({ env: { WEIR_URL: mock.url, WEIR_TOKEN: mock.state.token } });
  assert.equal(await run(["forward", INBOX], t.io), EXIT.usage);
  assert.match(t.err(), /--to/);
  t.cleanup();
});

test("replays method, body and headers, minus the stripped ones", async () => {
  const f = await session(["--to", `${base()}/hook`]);
  mock.ingest(
    INBOX,
    ev(1, {
      method: "PUT",
      headers: {
        host: "weir.example",
        "content-length": "999",
        connection: "keep-alive",
        "transfer-encoding": "chunked",
        "cf-ray": "abc",
        "cf-connecting-ip": "1.2.3.4",
        "content-type": "application/json",
        "x-signature": "sig-123",
        authorization: "Bearer upstream",
      },
      body: '{"hello":"wörld"}',
    }),
  );
  await waitFor(() => f.lines().length === 1, "result line");
  const got = received[0];
  assert.equal(got.method, "PUT");
  assert.equal(got.url, "/hook");
  assert.equal(got.body.toString("utf8"), '{"hello":"wörld"}');
  assert.equal(got.headers["x-signature"], "sig-123");
  assert.equal(got.headers.authorization, "Bearer upstream");
  assert.equal(got.headers["content-type"], "application/json");
  assert.equal(got.headers["cf-ray"], undefined);
  assert.equal(got.headers["cf-connecting-ip"], undefined);
  assert.notEqual(got.headers.host, "weir.example");
  assert.equal(got.headers["transfer-encoding"], undefined);
  assert.equal(got.headers["content-length"], String(Buffer.byteLength(got.body)));

  assert.match(f.lines()[0], /evt0001 PUT \/hook\/1 -> 204 \d+ms$/);
  assert.equal(await f.stop(), EXIT.interrupted);
  f.t.cleanup();
});

test("--preserve-path appends the original path and query", async () => {
  const f = await session(["--to", `${base()}/in`, "--preserve-path"]);
  mock.ingest(INBOX, ev(1, { path: "/stripe/events", query: "?x=1" }));
  await waitFor(() => received.length === 1, "request");
  assert.equal(received[0].url, "/in/stripe/events?x=1");
  await f.stop();
  f.t.cleanup();
});

test("binary bodies are sent as the original bytes", async () => {
  const bytes = Buffer.from([0x00, 0xff, 0x10, 0x80, 0xfe, 0x01]);
  const f = await session(["--to", `${base()}/bin`]);
  mock.ingest(INBOX, ev(1, { body: bytes.toString("base64"), bodyEncoding: "base64" }));
  await waitFor(() => received.length === 1, "request");
  assert.deepEqual([...received[0].body], [...bytes]);
  await f.stop();
  f.t.cleanup();
});

test("never follows a redirect: the 302 is reported and nothing else is requested", async () => {
  const f = await session(["--to", `${base()}/redirect`]);
  mock.ingest(INBOX, ev(1));
  await waitFor(() => f.lines().length === 1, "result line");
  assert.match(f.lines()[0], /-> 302 /);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(
    received.map((r) => r.url),
    ["/redirect"],
  );
  await f.stop();
  f.t.cleanup();
});

test("failures are reported and the stream continues", async () => {
  const f = await session(["--to", `${base()}/fail`, "--plain"]);
  mock.ingest(INBOX, ev(1));
  mock.ingest(INBOX, ev(2));
  await waitFor(() => f.lines().length === 2, "two result lines");
  assert.deepEqual(
    f.lines().map((l) => l.split("\t").slice(0, 4)),
    [
      ["evt0001", "POST", "/hook/1", "500"],
      ["evt0002", "POST", "/hook/2", "500"],
    ],
  );
  await f.stop();
  f.t.cleanup();

  // A target that is down: error column filled, status empty, still running afterwards.
  // A port that was just free: bind an ephemeral server, note the port, close it.
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const dead = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const g = await session(["--to", `http://127.0.0.1:${dead}/x`, "--plain"]);
  mock.ingest(INBOX, ev(3));
  await waitFor(() => g.lines().length === 1, "failure line");
  const cols = g.lines()[0].split("\t");
  assert.equal(cols[3], "");
  assert.match(cols[5], /ECONNREFUSED|fetch failed|ECONNRESET/);
  mock.ingest(INBOX, ev(4));
  await waitFor(() => g.lines().length === 2, "second failure line");
  await g.stop();
  g.t.cleanup();
});

test("--json prints one object per event with the target and status", async () => {
  const f = await session(["--to", `${base()}/j`, "--json"]);
  mock.ingest(INBOX, ev(1));
  await waitFor(() => f.lines().length === 1, "line");
  const o = JSON.parse(f.lines()[0]);
  assert.equal(o.id, "evt0001");
  assert.equal(o.status, 204);
  assert.equal(o.target, `${base()}/j`);
  assert.equal(o.error, null);
  await f.stop();
  f.t.cleanup();
});

test("a stuck target times out per request without stopping the stream", {
  timeout: 25000,
}, async () => {
  const f = await session(["--to", `${base()}/slow`, "--plain"]);
  mock.ingest(INBOX, ev(1));
  await waitFor(() => f.lines().length === 1, "timeout line", 15000);
  assert.match(f.lines()[0].split("\t")[5], /timed out after 10s/);
  await f.stop();
  f.t.cleanup();
});

test("--to pointing at the Weir server itself is refused before anything runs", async () => {
  const t = makeIo({ env: { WEIR_URL: mock.url, WEIR_TOKEN: mock.state.token } });
  assert.equal(await run(["forward", INBOX, "--to", `${mock.url}/loop`], t.io), EXIT.usage);
  assert.match(t.err(), /loop forever/);
  t.cleanup();
});
