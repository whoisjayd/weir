import assert from "node:assert/strict";
import { test } from "node:test";
import { EXIT, run, VERSION } from "../dist/lib.js";
import { ANSI, makeIo } from "./helpers.mjs";

test("the admin token is never accepted as a flag (exit 2)", async () => {
  for (const argv of [
    ["inboxes", "--token", "secret-value"],
    ["inboxes", "--token=secret-value"],
    ["login", "--admin-token", "secret-value"],
  ]) {
    const t = makeIo();
    const code = await run(argv, t.io);
    assert.equal(code, EXIT.usage);
    assert.match(t.err(), /cannot be passed as a flag/);
    assert.match(t.err(), /weir login/);
    assert.doesNotMatch(t.err(), /secret-value/);
    assert.equal(t.out(), "");
    t.cleanup();
  }
});

test("--version prints only the version on stdout", async () => {
  const t = makeIo();
  assert.equal(await run(["--version"], t.io), 0);
  assert.equal(t.out(), `${VERSION}\n`);
  assert.equal(t.err(), "");
  t.cleanup();
});

test("--help works for the top level and for every command, with examples and exit codes", async () => {
  const top = makeIo();
  assert.equal(await run(["--help"], top.io), 0);
  assert.match(top.out(), /Exit codes:/);
  assert.match(top.out(), /Examples:/);
  for (const c of ["login", "inboxes", "events", "tail", "forward"]) {
    const t = makeIo();
    assert.equal(await run([c, "--help"], t.io), 0, c);
    assert.match(t.out(), new RegExp(`Usage: weir ${c}`));
    assert.match(t.out(), /Examples:/);
    t.cleanup();
  }
  top.cleanup();
});

test("bad command and missing command exit 2 with the problem on stderr only", async () => {
  for (const argv of [["frobnicate"], []]) {
    const t = makeIo();
    assert.equal(await run(argv, t.io), EXIT.usage);
    assert.equal(t.out(), "");
    assert.match(t.err(), /error: /);
    t.cleanup();
  }
});

test("a help request on a non-TTY never emits ANSI; usage errors neither", async () => {
  const a = makeIo();
  await run(["--help"], a.io);
  assert.equal(ANSI.test(a.out() + a.err()), false);
  const b = makeIo();
  await run(["bogus"], b.io);
  assert.equal(ANSI.test(b.err()), false);
  a.cleanup();
  b.cleanup();
});

test("a usage error is coloured on a TTY, and plain with NO_COLOR", async () => {
  const on = makeIo({ stderrTty: true });
  await run(["bogus"], on.io);
  assert.equal(ANSI.test(on.err()), true);
  const off = makeIo({ stderrTty: true, env: { NO_COLOR: "1" } });
  await run(["bogus"], off.io);
  assert.equal(ANSI.test(off.err()), false);
  on.cleanup();
  off.cleanup();
});

test("readJsonCapped refuses bodies over the cap, declared or streamed", async () => {
  const { readJsonCapped } = await import("../dist/lib.js");
  const big = JSON.stringify({ pad: "x".repeat(200) });
  await assert.rejects(readJsonCapped(new Response(big), 100), /too large/);
  await assert.rejects(
    readJsonCapped(new Response(big, { headers: { "content-length": "999999" } }), 100),
    /too large/,
  );
  assert.deepEqual(await readJsonCapped(new Response('{"a":1}'), 100), { a: 1 });
});

test("expectArray rejects a response without the list, as a non-Weir server", async () => {
  const { expectArray, CliError } = await import("../dist/lib.js");
  assert.deepEqual(expectArray([1], "events", "https://x"), [1]);
  for (const bad of [null, undefined, {}, "x"]) {
    assert.throws(
      () => expectArray(bad, "events", "https://x"),
      (e) =>
        e instanceof CliError && e.exit === 3 && /does not look like a Weir server/.test(e.fix),
    );
  }
});
