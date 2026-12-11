import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Ui, VERSION } from "../dist/lib.js";
import { ANSI, makeIo } from "./helpers.mjs";
import { makeEvent, startMock } from "./mock-server.mjs";

const BIN = fileURLToPath(new URL("../dist/weir.js", import.meta.url));
const INBOX = "ibx1.sig";
let mock;
let home;

before(async () => {
  mock = await startMock({ events: { [INBOX]: [] } });
  home = mkdtempSync(join(tmpdir(), "weir-cli-bin-"));
});
after(() => mock.close());

const baseEnv = () => ({
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  HOME: home,
  USERPROFILE: home,
  APPDATA: join(home, "AppData"),
  XDG_CONFIG_HOME: join(home, ".config"),
});

/** Async on purpose: the mock server lives in this process, so the event loop must stay free. */
function weir(args, { env = {}, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: { ...baseEnv(), ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => {
      stdout += c;
    });
    child.stderr.on("data", (c) => {
      stderr += c;
    });
    const timer = setTimeout(() => child.kill(), 15000);
    child.on("error", reject);
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
    child.stdin.end(input ?? "");
  });
}

async function waitFor(predicate, what, timeoutMs = 8000) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

test("binary: --version, --help and bad usage have the documented exit codes", async () => {
  const v = await weir(["--version"]);
  assert.equal(v.status, 0);
  assert.equal(v.stdout, `${VERSION}\n`);
  const h = await weir(["--help"]);
  assert.equal(h.status, 0);
  assert.match(h.stdout, /Usage:/);
  assert.equal(ANSI.test(h.stdout + h.stderr), false, "piped output has no ANSI");
  const bad = await weir(["frobnicate"]);
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, "");
  const token = await weir(["inboxes", "--token", "abc"]);
  assert.equal(token.status, 2);
  assert.doesNotMatch(token.stderr, /abc\b/);
});

test("binary: login from piped stdin, then inboxes works from the config file", async () => {
  const login = await weir(["login", "--url", mock.url], { input: `${mock.state.token}\n` });
  assert.equal(login.status, 0, login.stderr);
  assert.doesNotMatch(login.stdout + login.stderr, new RegExp(mock.state.token));
  const list = await weir(["inboxes", "--json"]);
  assert.equal(list.status, 0, list.stderr);
  assert.deepEqual(JSON.parse(list.stdout).inboxes, []);
});

test("binary: an unconfigured run says how to fix it (exit 3)", async () => {
  const fresh = mkdtempSync(join(tmpdir(), "weir-cli-fresh-"));
  const r = await weir(["inboxes"], {
    env: {
      HOME: fresh,
      USERPROFILE: fresh,
      APPDATA: fresh,
      XDG_CONFIG_HOME: join(fresh, ".config"),
    },
  });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /Set the URL with `weir login` or WEIR_URL/);
});

test("binary: SIGINT closes the socket and exits 130", {
  skip:
    process.platform === "win32" &&
    "Windows cannot deliver a real SIGINT to a child process; see the in-process shutdown tests",
}, async () => {
  const child = spawn(process.execPath, [BIN, "tail", INBOX], {
    env: { ...baseEnv(), WEIR_URL: mock.url, WEIR_TOKEN: mock.state.token },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let err = "";
  child.stderr.on("data", (c) => {
    err += c;
  });
  const exited = new Promise((resolve) =>
    child.on("exit", (code, signal) => resolve({ code, signal })),
  );
  await waitFor(() => err.includes("Listening"), "tail ready");
  const socket = mock.sockets.at(-1);
  child.kill("SIGINT");
  const { code } = await exited;
  assert.equal(code, 130);
  await waitFor(() => socket.ws.readyState === 3, "server sees the socket closed");
});

test("binary: tail piped into a reader that quits exits 0 (EPIPE is not an error)", async () => {
  const child = spawn(process.execPath, [BIN, "tail", INBOX, "--plain"], {
    env: { ...baseEnv(), WEIR_URL: mock.url, WEIR_TOKEN: mock.state.token },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let err = "";
  child.stderr.on("data", (c) => {
    err += c;
  });
  const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
  await waitFor(() => err.includes("Listening"), "tail ready");
  const lines = [];
  child.stdout.on("data", (c) => lines.push(String(c)));
  mock.ingest(INBOX, makeEvent(1, { arrivedAt: Date.now() + 1000 }));
  await waitFor(() => lines.length > 0, "first line");
  child.stdout.destroy(); // the reader goes away, like `| head -n 1`
  const pump = setInterval(
    () =>
      mock.ingest(
        INBOX,
        makeEvent(Math.floor(Math.random() * 1e6), { arrivedAt: Date.now() + 5000 }),
      ),
    50,
  );
  const code = await Promise.race([
    exited,
    new Promise((r) => setTimeout(() => r("still running"), 8000)),
  ]);
  clearInterval(pump);
  if (code === "still running") child.kill();
  assert.equal(code, 0);
});

test("shutdown restores the terminal: raw mode off, cursor shown, colours reset", () => {
  const raw = {
    isTTY: true,
    isRaw: true,
    setRawMode(m) {
      this.isRaw = m;
    },
  };
  const t = makeIo({ stderrTty: true, stdin: Object.assign(Object.create(null), raw) });
  const ui = new Ui(t.io, {
    url: undefined,
    json: false,
    plain: false,
    noColor: false,
    quiet: false,
    verbose: 0,
    help: false,
    version: false,
  });
  ui.restoreTerminal();
  assert.equal(t.io.stdin.isRaw, false);
  assert.equal(t.err(), "\u001b[?25h\u001b[0m");
  const off = makeIo({ stderrTty: true, env: { NO_COLOR: "1" } });
  new Ui(off.io, {
    url: undefined,
    json: false,
    plain: false,
    noColor: false,
    quiet: false,
    verbose: 0,
    help: false,
    version: false,
  }).restoreTerminal();
  assert.equal(off.err(), "", "nothing written when no colour was ever used");
  t.cleanup();
  off.cleanup();
});

test("Ctrl+C in-process: aborting the signal ends tail with 130 and closes the socket", async () => {
  const { run } = await import("../dist/lib.js");
  const t = makeIo({ env: { WEIR_URL: mock.url, WEIR_TOKEN: mock.state.token } });
  const before = mock.sockets.length;
  const done = run(["tail", INBOX], t.io);
  await waitFor(() => t.err().includes("Listening"), "ready");
  t.controller.abort();
  assert.equal(await done, 130);
  await waitFor(() => mock.sockets[before]?.ws.readyState === 3, "socket closed");
  t.cleanup();
});
