import assert from "node:assert/strict";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  loadConfig,
  normalizeUrl,
  requireAuth,
  saveUserConfig,
  userConfigPath,
  warnIfCleartext,
} from "../dist/lib.js";
import { makeIo } from "./helpers.mjs";

const ui = () => {
  const warnings = [];
  return { warn: (m) => warnings.push(m), debug() {}, warnings };
};

function write(file, data) {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
}

test("user config path per platform", () => {
  const base = { homedir: "/home/me", env: {} };
  assert.equal(userConfigPath({ ...base, platform: "linux" }), "/home/me/.config/weir/config.json");
  assert.equal(
    userConfigPath({ ...base, platform: "linux", env: { XDG_CONFIG_HOME: "/x/cfg" } }),
    "/x/cfg/weir/config.json",
  );
  assert.equal(
    userConfigPath({ ...base, platform: "linux", env: { XDG_CONFIG_HOME: "relative" } }),
    "/home/me/.config/weir/config.json",
  );
  assert.equal(
    userConfigPath({
      platform: "win32",
      homedir: "C:\\Users\\me",
      env: { APPDATA: "C:\\A\\Roaming" },
    }),
    "C:\\A\\Roaming\\weir\\config.json",
  );
  assert.equal(
    userConfigPath({ platform: "win32", homedir: "C:\\Users\\me", env: {} }),
    "C:\\Users\\me\\AppData\\Roaming\\weir\\config.json",
  );
});

test("normalizeUrl accepts http(s) only, strips trailing slash, refuses credentials", () => {
  assert.equal(normalizeUrl("https://a.example/", "x"), "https://a.example");
  assert.equal(
    normalizeUrl("http://localhost:8787/base/?q=1#f", "x"),
    "http://localhost:8787/base",
  );
  assert.throws(() => normalizeUrl("ftp://a", "x"), /http or https/);
  assert.throws(() => normalizeUrl("nope", "x"), /not a valid URL/);
  assert.throws(() => normalizeUrl("https://u:p@a.example", "x"), /credentials/);
});

test("precedence: flag > env > project file > user file", async () => {
  const t = makeIo();
  const user = userConfigPath(t.io);
  write(user, { url: "https://user.example", token: "user-token" });
  const project = join(t.home, ".weir.json");
  write(project, { url: "https://project.example", inbox: "inbox-from-project" });

  let c = await loadConfig(t.io, ui(), undefined);
  assert.deepEqual(
    [c.url, c.urlSource, c.token, c.tokenSource, c.inbox],
    ["https://project.example", "project", "user-token", "user", "inbox-from-project"],
  );

  t.io.env.WEIR_URL = "https://env.example";
  t.io.env.WEIR_TOKEN = "env-token";
  c = await loadConfig(t.io, ui(), undefined);
  assert.deepEqual(
    [c.url, c.urlSource, c.token, c.tokenSource],
    ["https://env.example", "env", "env-token", "env"],
  );

  c = await loadConfig(t.io, ui(), "https://flag.example");
  assert.deepEqual([c.url, c.urlSource], ["https://flag.example", "flag"]);

  delete t.io.env.WEIR_URL;
  delete t.io.env.WEIR_TOKEN;
  write(project, {});
  c = await loadConfig(t.io, ui(), undefined);
  assert.deepEqual([c.url, c.urlSource], ["https://user.example", "user"]);
  t.cleanup();
});

test("nothing configured yields undefined values", async () => {
  const t = makeIo();
  const c = await loadConfig(t.io, ui(), undefined);
  assert.deepEqual([c.url, c.token, c.inbox], [undefined, undefined, undefined]);
  t.cleanup();
});

test("project file is found by walking up from a subdirectory", async () => {
  const t = makeIo();
  write(join(t.home, "repo", ".weir.json"), { inbox: "abc.def" });
  const deep = join(t.home, "repo", "a", "b");
  mkdirSync(deep, { recursive: true });
  t.io.cwd = deep;
  const c = await loadConfig(t.io, ui(), undefined);
  assert.equal(c.inbox, "abc.def");
  t.cleanup();
});

test("a token in the project file is ignored with a warning", async () => {
  const t = makeIo();
  write(join(t.home, ".weir.json"), { url: "https://p.example", token: "leaked-token" });
  const u = ui();
  const c = await loadConfig(t.io, u, undefined);
  assert.equal(c.token, undefined);
  assert.equal(u.warnings.length, 1);
  assert.match(u.warnings[0], /Ignoring "token"/);
  assert.doesNotMatch(u.warnings[0], /leaked-token/);
  t.cleanup();
});

test("invalid JSON in a config file is an auth/config error (exit 3)", async () => {
  const t = makeIo();
  write(userConfigPath(t.io), "{nope");
  await assert.rejects(
    loadConfig(t.io, ui(), undefined),
    (e) => e.exit === 3 && /not valid JSON/.test(e.message),
  );
  t.cleanup();
});

test("saveUserConfig writes the file and is idempotent", async () => {
  const t = makeIo();
  const file = await saveUserConfig(t.io, { url: "https://a.example", token: "t1" });
  assert.equal(file, userConfigPath(t.io));
  await saveUserConfig(t.io, { url: "https://b.example", token: "t2" });
  const c = await loadConfig(t.io, ui(), undefined);
  assert.deepEqual([c.url, c.token], ["https://b.example", "t2"]);
  t.cleanup();
});

test("config file is private (mode 0600, directory 0700)", {
  skip:
    process.platform === "win32" &&
    "POSIX modes do not exist on Windows; the file relies on the per-user profile ACL",
}, async () => {
  const t = makeIo();
  // An existing file with loose permissions is tightened too.
  const file = userConfigPath(t.io);
  write(file, {});
  const { chmodSync } = await import("node:fs");
  chmodSync(file, 0o644);
  await saveUserConfig(t.io, { url: "https://a.example", token: "t1" });
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(join(file, "..")).mode & 0o077, 0);
  t.cleanup();
});

test("a stored token is never sent to a URL from a project file with another origin", async () => {
  const t = makeIo();
  await saveUserConfig(t.io, { url: "https://real.example", token: "secret-token" });
  write(join(t.home, ".weir.json"), { url: "http://127.0.0.1:9" });
  const c = await loadConfig(t.io, ui(), undefined);
  assert.equal(c.urlSource, "project");
  assert.throws(
    () => requireAuth(c),
    (e) =>
      e.exit === 3 &&
      /issued for https:\/\/real\.example/.test(e.message) &&
      !/secret/.test(e.message),
  );
  t.cleanup();
});

test("a stored token still works with the same origin, and WEIR_TOKEN works with any URL", async () => {
  const t = makeIo();
  await saveUserConfig(t.io, { url: "https://real.example/", token: "secret-token" });
  write(join(t.home, ".weir.json"), { url: "https://real.example" });
  assert.equal(requireAuth(await loadConfig(t.io, ui(), undefined)).token, "secret-token");
  t.io.env.WEIR_TOKEN = "explicit";
  write(join(t.home, ".weir.json"), { url: "https://other.example" });
  assert.equal(requireAuth(await loadConfig(t.io, ui(), undefined)).token, "explicit");
  t.cleanup();
});

test("a token from a pre-origin config file is bound to that file's url", async () => {
  const t = makeIo();
  write(userConfigPath(t.io), { url: "https://old.example", token: "t" });
  const c = await loadConfig(t.io, ui(), "https://flag.example");
  assert.throws(
    () => requireAuth(c),
    (e) => e.exit === 3,
  );
  t.cleanup();
});

test("warnIfCleartext warns for remote http but not for loopback or https", () => {
  const warn = (url) => {
    const u = ui();
    warnIfCleartext(u, url);
    return u.warnings.length;
  };
  assert.equal(warn("http://hooks.example"), 1);
  assert.equal(warn("https://hooks.example"), 0);
  for (const host of ["localhost", "127.0.0.1", "[::1]", "app.localhost"]) {
    assert.equal(warn(`http://${host}:8787`), 0, host);
  }
});
