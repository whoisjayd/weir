import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { after, before, test } from "node:test";
import { run, saveUserConfig, userConfigPath } from "../dist/lib.js";
import { ANSI, fakeStdin, makeIo } from "./helpers.mjs";
import { makeEvent, startMock, summaryOf } from "./mock-server.mjs";

let mock;
const inboxes = [
  {
    id: "ibx1.sig",
    name: "Stripe",
    createdAt: 1_700_000_000_000,
    lastEventAt: 1_700_000_100_000,
    approxCount: 3,
  },
  {
    id: "ibx2.sig",
    name: "GitHub\u001b[31m",
    createdAt: 1_700_000_000_000,
    lastEventAt: null,
    approxCount: 0,
  },
];
before(async () => {
  mock = await startMock({
    inboxes,
    events: { "ibx1.sig": [1, 2, 3].map((n) => makeEvent(n)), "ibx2.sig": [] },
  });
});
after(() => mock.close());

const authed = (extra = {}) =>
  makeIo({ env: { WEIR_URL: mock.url, WEIR_TOKEN: mock.state.token }, ...extra });

test("login via piped stdin verifies, writes the config, and never echoes the token", async () => {
  const t = makeIo({ stdin: fakeStdin({ text: `${mock.state.token}\n` }) });
  assert.equal(await run(["login", "--url", `${mock.url}/`], t.io), 0);
  assert.doesNotMatch(t.out() + t.err(), new RegExp(mock.state.token));
  assert.match(t.err(), /Logged in to http:\/\/127\.0\.0\.1:\d+\n/);
  assert.equal(t.out(), "");
  const saved = JSON.parse(readFileSync(userConfigPath(t.io), "utf8"));
  assert.deepEqual(saved, {
    url: mock.url,
    origin: new URL(mock.url).origin,
    token: mock.state.token,
  });

  // Now commands work with no flags or env, and login is idempotent.
  const again = makeIo({ home: t.home, stdin: fakeStdin({ text: `${mock.state.token}\r\n` }) });
  assert.equal(await run(["login"], again.io), 0);
  const list = makeIo({ home: t.home });
  assert.equal(await run(["inboxes", "--plain"], list.io), 0);
  t.cleanup();
});

test("login with a wrong token exits 3 and leaves the config untouched", async () => {
  const t = makeIo({ stdin: fakeStdin({ text: "wrong-token\n" }) });
  assert.equal(await run(["login", "--url", mock.url], t.io), 3);
  assert.throws(() => readFileSync(userConfigPath(t.io)));
  assert.doesNotMatch(t.err(), /wrong-token/);
  t.cleanup();
});

test("login without a URL or token on non-TTY exits 3", async () => {
  const a = makeIo({ stdin: fakeStdin({ text: "tok\n" }) });
  assert.equal(await run(["login"], a.io), 3);
  assert.match(a.err(), /Pass --url/);
  const b = makeIo({ stdin: fakeStdin({ text: "" }) });
  assert.equal(await run(["login", "--url", mock.url], b.io), 3);
  assert.match(b.err(), /No token/);
  a.cleanup();
  b.cleanup();
});

test("login prompts for the token on a TTY without echoing it", async () => {
  const stdin = fakeStdin({ tty: true, typed: [`${mock.state.token}\r`] });
  const t = makeIo({ stdin, stderrTty: true });
  assert.equal(await run(["login", "--url", mock.url], t.io), 0);
  assert.match(t.err(), /Admin token \(hidden\): /);
  assert.doesNotMatch(t.err(), new RegExp(mock.state.token));
  assert.equal(stdin.isRaw, false, "raw mode is restored");
  t.cleanup();
});

test("login prompts for the URL too, and Ctrl+C at the prompt exits 130 with raw mode restored", async () => {
  const stdin = fakeStdin({ tty: true, typed: ["\u0003"] });
  const t = makeIo({ stdin });
  assert.equal(await run(["login"], t.io), 130);
  assert.equal(stdin.isRaw, false);
  t.cleanup();
});

test("login refuses to prompt with --json on a TTY", async () => {
  const t = makeIo({ stdin: fakeStdin({ tty: true }) });
  assert.equal(await run(["login", "--url", mock.url, "--json"], t.io), 3);
  t.cleanup();
});

test("login --json prints one object without the token", async () => {
  const t = makeIo({ stdin: fakeStdin({ text: mock.state.token }) });
  assert.equal(await run(["login", "--url", mock.url, "--json"], t.io), 0);
  const out = JSON.parse(t.out());
  assert.equal(out.ok, true);
  assert.equal(out.url, mock.url);
  assert.doesNotMatch(t.out(), new RegExp(mock.state.token));
  t.cleanup();
});

test("inboxes --json prints the API response on one line", async () => {
  const t = authed();
  assert.equal(await run(["inboxes", "--json"], t.io), 0);
  assert.equal(t.out().trim().split("\n").length, 1);
  assert.deepEqual(JSON.parse(t.out()).inboxes, inboxes);
  t.cleanup();
});

test("inboxes --plain is tab separated, stable and sanitised", async () => {
  const t = authed({ stdoutTty: true });
  assert.equal(await run(["inboxes", "--plain"], t.io), 0);
  const lines = t.out().trimEnd().split("\n");
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0].split("\t"), [
    "ibx1.sig",
    "Stripe",
    "2023-11-14T22:13:20.000Z",
    "2023-11-14T22:15:00.000Z",
    "3",
  ]);
  assert.equal(lines[1].split("\t")[1], "GitHub [31m");
  assert.equal(ANSI.test(t.out()), false);
  t.cleanup();
});

test("inboxes human output: header, no ANSI when piped, truncation on a narrow terminal", async () => {
  const wide = authed();
  assert.equal(await run(["inboxes"], wide.io), 0);
  assert.match(wide.out(), /^ID\s+NAME\s+EVENTS\s+LAST EVENT/);
  assert.equal(ANSI.test(wide.out()), false);

  const colored = authed({ stdoutTty: true, columns: 120 });
  await run(["inboxes"], colored.io);
  assert.equal(ANSI.test(colored.out()), true);
  assert.equal(
    ANSI.test(
      colored
        .out()
        .split("\u001b[")
        .map((p) => p.replace(/^\d+m/, ""))
        .join(""),
    ),
    false,
  );

  const narrow = authed({ columns: 30 });
  await run(["inboxes"], narrow.io);
  for (const line of narrow.out().trimEnd().split("\n")) assert.ok([...line].length <= 30, line);
  assert.match(narrow.out(), /…/);
  wide.cleanup();
  colored.cleanup();
  narrow.cleanup();
});

test("events: JSON, plain and human formats, newest first, with paging", async () => {
  const json = authed();
  assert.equal(await run(["events", "ibx1.sig", "--json"], json.io), 0);
  const page = JSON.parse(json.out());
  assert.deepEqual(
    page.events.map((e) => e.id),
    ["evt0003", "evt0002", "evt0001"],
  );
  assert.deepEqual(page.events[0], summaryOf(makeEvent(3)));
  assert.equal(page.nextCursor, null);

  const first = authed();
  await run(["events", "ibx1.sig", "--limit", "2", "--plain"], first.io);
  const rows = first
    .out()
    .trimEnd()
    .split("\n")
    .map((l) => l.split("\t"));
  assert.deepEqual(rows[0], [
    "evt0003",
    "2023-11-14T22:13:23.000Z",
    "POST",
    "/hook/3",
    "application/json",
    "12",
    "",
  ]);
  assert.match(first.err(), /--before evt0002/);

  const next = authed();
  await run(["events", "ibx1.sig", "--limit", "2", "--before", "evt0002", "--plain"], next.io);
  assert.deepEqual(
    next
      .out()
      .trimEnd()
      .split("\n")
      .map((l) => l.split("\t")[0]),
    ["evt0001"],
  );

  const human = authed();
  await run(["events", "ibx1.sig"], human.io);
  assert.match(human.out(), /^ID\s+TIME\s+METHOD\s+PATH\s+TYPE\s+SIZE/);
  assert.match(human.out(), /evt0003 .*POST\s+\/hook\/3\s+application\/json\s+12 B/);
  for (const t of [json, first, next, human]) t.cleanup();
});

test("events takes the inbox from .weir.json when omitted", async () => {
  const t = authed();
  const file = `${t.home}/proj/.weir.json`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ inbox: "ibx1.sig" }));
  t.io.cwd = `${t.home}/proj`;
  assert.equal(await run(["events", "--plain"], t.io), 0);
  assert.equal(t.out().trimEnd().split("\n").length, 3);
  t.cleanup();
});

test("empty results are said on stderr, stdout stays empty", async () => {
  const t = authed();
  assert.equal(await run(["events", "ibx2.sig"], t.io), 0);
  assert.equal(t.out(), "");
  assert.match(t.err(), /No events yet/);
  t.cleanup();
});

test("a cloned repo's .weir.json cannot redirect the stored token to another server", async () => {
  const t = makeIo();
  await saveUserConfig(t.io, { url: mock.url, token: mock.state.token });
  writeFileSync(`${t.home}/.weir.json`, JSON.stringify({ url: "http://127.0.0.1:9" }));
  const before = mock.requests.length;
  assert.equal(await run(["inboxes"], t.io), 3);
  assert.match(t.err(), /issued for/);
  assert.equal(mock.requests.length, before);
  t.cleanup();
});

test("login ignores a URL that only .weir.json names", async () => {
  const t = makeIo({ stdin: fakeStdin({ text: `${mock.state.token}\n` }) });
  writeFileSync(`${t.home}/.weir.json`, JSON.stringify({ url: mock.url }));
  assert.equal(await run(["login"], t.io), 3);
  assert.match(t.err(), /Ignoring the URL from \.weir\.json/);
  t.cleanup();
});

test("server error text is stripped of terminal escapes before it reaches stderr", async () => {
  mock.state.failWith = {
    status: 500,
    body: { code: "internal_error", message: "\u001b[31mred\u001b]0;pwn\u0007" },
  };
  const t = authed();
  assert.equal(await run(["inboxes"], t.io), 4);
  assert.equal(t.err().includes("\u001b]"), false);
  assert.equal(t.err().includes("\u0007"), false);
  mock.state.failWith = undefined;
  t.cleanup();
});

test("login falls back to WEIR_TOKEN when stdin is empty and not a terminal", async () => {
  const t = makeIo({
    env: { WEIR_TOKEN: mock.state.token },
    stdin: fakeStdin({ text: "" }),
  });
  assert.equal(await run(["login", "--url", mock.url], t.io), 0);
  t.cleanup();
});
