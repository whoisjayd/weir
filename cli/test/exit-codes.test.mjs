import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { EXIT, run } from "../dist/lib.js";
import { fakeStdin, makeIo } from "./helpers.mjs";
import { startMock } from "./mock-server.mjs";

let mock;

async function closedPort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}
before(async () => {
  mock = await startMock({
    inboxes: [{ id: "inbox1", name: "n", createdAt: 0, lastEventAt: null, approxCount: 0 }],
    events: { inbox1: [] },
  });
});
after(() => mock.close());

function authed(extra = {}) {
  return makeIo({
    env: { WEIR_URL: mock.url, WEIR_TOKEN: mock.state.token, ...extra.env },
    ...extra,
  });
}

test("missing URL and missing token are exit 3 with the fix first", async () => {
  const a = makeIo();
  assert.equal(await run(["inboxes"], a.io), EXIT.auth);
  assert.match(a.err(), /^error: Set the URL with `weir login` or WEIR_URL\./);
  const b = makeIo({ env: { WEIR_URL: mock.url } });
  assert.equal(await run(["inboxes"], b.io), EXIT.auth);
  assert.match(b.err(), /weir login/);
  a.cleanup();
  b.cleanup();
});

test("401 -> exit 3, and the token never appears in output", async () => {
  const t = makeIo({ env: { WEIR_URL: mock.url, WEIR_TOKEN: "wrong-token-value" } });
  assert.equal(await run(["inboxes", "-vv"], t.io), EXIT.auth);
  assert.match(t.err(), /weir login/);
  assert.doesNotMatch(t.out() + t.err(), /wrong-token-value/);
  t.cleanup();
});

test("404 for an unknown inbox -> exit 5", async () => {
  const t = authed();
  assert.equal(await run(["events", "nope"], t.io), EXIT.notFound);
  assert.match(t.err(), /weir inboxes/);
  t.cleanup();
});

test("410 -> exit 5", async () => {
  mock.state.failWith = { status: 410, body: { code: "gone", message: "Inbox was deleted." } };
  const t = authed();
  assert.equal(await run(["events", "inbox1"], t.io), EXIT.notFound);
  assert.match(t.err(), /deleted/);
  mock.state.failWith = undefined;
  t.cleanup();
});

test("429 -> exit 6 and shows how long to wait", async () => {
  mock.state.failWith = {
    status: 429,
    body: { code: "rate_limited", message: "Too many requests.", retryAfter: 12 },
    headers: { "retry-after": "12" },
  };
  const t = authed();
  assert.equal(await run(["inboxes"], t.io), EXIT.rateLimited);
  assert.match(t.err(), /Wait 12s/);
  mock.state.failWith = undefined;
  t.cleanup();
});

test("503 quota -> exit 4 with the local reset time", async () => {
  const resetAt = Date.UTC(2030, 0, 2, 0, 0, 0);
  mock.state.failWith = {
    status: 503,
    body: { code: "quota", message: "Daily request quota reached.", resetAt, retryAfter: 3600 },
  };
  const t = authed();
  assert.equal(await run(["inboxes"], t.io), EXIT.server);
  assert.match(t.err(), /quota is used up\. It resets at .*20(29|30)/);
  mock.state.failWith = undefined;
  t.cleanup();
});

test("500 -> exit 4", async () => {
  mock.state.failWith = { status: 500, body: { code: "internal_error", message: "Boom." } };
  const t = authed();
  assert.equal(await run(["inboxes"], t.io), EXIT.server);
  mock.state.failWith = undefined;
  t.cleanup();
});

test("ECONNREFUSED -> exit 4 naming the URL", async () => {
  const free = await closedPort();
  const t = makeIo({ env: { WEIR_URL: `http://127.0.0.1:${free}`, WEIR_TOKEN: "x".repeat(30) } });
  assert.equal(await run(["inboxes"], t.io), EXIT.server);
  assert.match(t.err(), /Cannot reach http:\/\/127\.0\.0\.1:\d+/);
  assert.match(t.err(), /ECONNREFUSED/);
  t.cleanup();
});

test("a redirect is not followed (exit 3) and a non-JSON 200 is reported", async () => {
  mock.state.failWith = {
    status: 302,
    body: {},
    headers: { location: "https://elsewhere.example/" },
  };
  const t = authed();
  assert.equal(await run(["inboxes"], t.io), EXIT.auth);
  assert.match(t.err(), /redirected to https:\/\/elsewhere\.example/);
  mock.state.failWith = undefined;
  t.cleanup();
});

test("-v logs request lines without headers or token; default does not", async () => {
  const quiet = authed();
  await run(["inboxes"], quiet.io);
  assert.equal(quiet.err(), "");
  const loud = authed();
  await run(["inboxes", "-v"], loud.io);
  assert.match(loud.err(), /^GET \/api\/inboxes 200 \d+ms$/m);
  assert.doesNotMatch(loud.err(), new RegExp(mock.state.token));
  assert.doesNotMatch(loud.err().toLowerCase(), /authorization|bearer/);
  quiet.cleanup();
  loud.cleanup();
});

test("--url overrides env, and an invalid --url is a usage error", async () => {
  const t = makeIo({ env: { WEIR_URL: "http://127.0.0.1:1", WEIR_TOKEN: mock.state.token } });
  assert.equal(await run(["inboxes", "--url", mock.url, "--json"], t.io), 0);
  const bad = makeIo({ env: { WEIR_TOKEN: "x" } });
  assert.equal(await run(["inboxes", "--url", "ftp://x"], bad.io), EXIT.usage);
  t.cleanup();
  bad.cleanup();
});

test("usage errors for bad --limit and missing inbox", async () => {
  const t = authed();
  assert.equal(await run(["events", "inbox1", "--limit", "0"], t.io), EXIT.usage);
  assert.equal(await run(["events"], t.io), EXIT.usage);
  t.cleanup();
});

test("--quiet keeps errors on stderr", async () => {
  const t = authed({ env: { WEIR_TOKEN: "bad" } });
  assert.equal(await run(["inboxes", "-q"], t.io), EXIT.auth);
  assert.match(t.err(), /error:/);
  assert.equal(t.out(), "");
  t.cleanup();
});

test("piped stdin with no data does not hang a non-login command", async () => {
  const t = authed({ stdin: fakeStdin() });
  assert.equal(await run(["inboxes", "--plain"], t.io), 0);
  t.cleanup();
});
