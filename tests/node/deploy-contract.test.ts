import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_TOKEN, ROUTES } from "../../src/shared/constants";
import { validateReplayUrl } from "../../src/worker/replay/ssrf";

const ROOT = path.resolve(import.meta.dirname, "../..");

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function stripJsonComments(jsonc: string): string {
  return jsonc.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

describe("One-Click Deploy Contract (D1-D8)", () => {
  it("D1 & D2: package.json lives at root with build/deploy scripts and separate CLI", () => {
    const pkg = JSON.parse(readText("package.json")) as {
      scripts?: Record<string, string>;
      cloudflare?: { bindings?: Record<string, { description?: string }> };
    };
    expect(pkg.scripts?.build).toBeTruthy();
    expect(pkg.scripts?.deploy).toBeTruthy();
    expect(fs.existsSync(path.join(ROOT, "cli/package.json"))).toBe(true);
    expect(pkg.scripts?.build?.includes("cli")).toBe(false);
  });

  it("D3: .dev.vars.example contains exactly one uncommented entry (ADMIN_TOKEN placeholder)", () => {
    const raw = readText(".dev.vars.example");
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith("#"));

    expect(lines).toHaveLength(1);
    const [key, value] = lines[0]!.split("=");
    expect(key).toBe("ADMIN_TOKEN");
    expect(value).toBe(ADMIN_TOKEN.placeholder);
  });

  it("D4: package.json cloudflare.bindings documents ADMIN_TOKEN, RETENTION_DAYS, MAX_EVENTS_PER_INBOX", () => {
    const pkg = JSON.parse(readText("package.json")) as {
      cloudflare?: { bindings?: Record<string, { description?: string }> };
    };
    const bindings = pkg.cloudflare?.bindings;
    expect(bindings).toBeDefined();
    expect(bindings?.ADMIN_TOKEN?.description).toBeTruthy();
    expect(bindings?.RETENTION_DAYS?.description).toBeTruthy();
    expect(bindings?.MAX_EVENTS_PER_INBOX?.description).toBeTruthy();

    const adminDesc = bindings!.ADMIN_TOKEN!.description!.toLowerCase();
    expect(adminDesc).toMatch(/openssl|random|generate/);
    expect(adminDesc).toMatch(/manage/);
    expect(adminDesc).toMatch(/invalidat/);
  });

  it("D6 & D7: wrangler.jsonc declares only the two SQLite DO bindings via exports and static assets", () => {
    const wrangler = JSON.parse(stripJsonComments(readText("wrangler.jsonc"))) as Record<
      string,
      unknown
    >;

    const disallowedKeys = [
      "kv_namespaces",
      "d1_databases",
      "r2_buckets",
      "queues",
      "ai",
      "vars",
      "services",
      "hyperdrive",
      "vectorize",
      "analytics_engine_datasets",
      "browser",
      "mtls_certificates",
      "migrations",
    ];
    for (const key of disallowedKeys) {
      expect(wrangler[key]).toBeUndefined();
    }

    const assets = wrangler.assets as { directory?: string; binding?: string } | undefined;
    expect(assets?.directory).toBe("./dist/client");
    expect(assets?.binding).toBe("ASSETS");

    const doBindings = (
      wrangler.durable_objects as { bindings?: Array<{ name: string; class_name: string }> }
    )?.bindings;
    expect(doBindings).toHaveLength(2);
    expect(doBindings).toEqual([
      { name: "INBOX_DO", class_name: "InboxDurableObject" },
      { name: "REGISTRY_DO", class_name: "RegistryDurableObject" },
    ]);

    const exportsMap = wrangler.exports as Record<string, { type: string; storage: string }>;
    expect(exportsMap).toEqual({
      InboxDurableObject: { type: "durable-object", storage: "sqlite" },
      RegistryDurableObject: { type: "durable-object", storage: "sqlite" },
    });
  });

  it("D6: binding allow-list is exactly the two SQLite Durable Objects and ASSETS", () => {
    const wrangler = JSON.parse(stripJsonComments(readText("wrangler.jsonc"))) as Record<
      string,
      unknown
    >;
    const allowedTopLevel = new Set([
      "$schema",
      "name",
      "main",
      "compatibility_date",
      "assets",
      "durable_objects",
      "exports",
    ]);
    expect(Object.keys(wrangler).filter((k) => !allowedTopLevel.has(k))).toEqual([]);

    const bindings = (
      wrangler.durable_objects as { bindings: Array<{ name: string; class_name: string }> }
    ).bindings;
    const exported = Object.keys(wrangler.exports as object);
    const source = readText("src/worker/index.ts");
    for (const binding of bindings) {
      expect(exported, binding.class_name).toContain(binding.class_name);
      expect(source, binding.class_name).toMatch(
        new RegExp(`export \\{[^}]*\\b${binding.class_name}\\b`),
      );
    }
    expect(exported.sort()).toEqual(bindings.map((b) => b.class_name).sort());
    expect((wrangler.assets as { binding: string }).binding).toBe("ASSETS");
  });

  it("D6: the Worker runs first only for API, ingest, live feed and health routes", () => {
    const wrangler = JSON.parse(stripJsonComments(readText("wrangler.jsonc"))) as {
      assets: { run_worker_first: string[] };
    };
    expect(wrangler.assets.run_worker_first).toEqual([
      `${ROUTES.apiPrefix}/*`,
      `${ROUTES.ingestPrefix}/*`,
      `${ROUTES.wsPrefix}/*`,
      ROUTES.health,
    ]);
  });

  it("Privacy: index.html and client source contain zero third-party runtime URLs", () => {
    const filesToCheck: string[] = [path.join(ROOT, "index.html")];
    const collectFiles = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) collectFiles(full);
        else if (/\.(ts|tsx|css|html|js)$/.test(entry.name)) filesToCheck.push(full);
      }
    };
    collectFiles(path.join(ROOT, "src/client"));

    const urlPattern = /https?:\/\/[^\s"'`)>]+/gi;
    for (const file of filesToCheck) {
      const content = fs.readFileSync(file, "utf8");
      const matches = content.match(urlPattern) ?? [];
      for (const match of matches) {
        // Only placeholder/example URLs inside UI copy (e.g. http://localhost:3000, https://example.com) are allowed, never fonts/CDNs/analytics
        const isSafeExample =
          match.startsWith("http://localhost:") ||
          match.startsWith("https://example.com") ||
          match === "http://www.w3.org/2000/svg";
        expect(isSafeExample, `Unexpected external URL ${match} in ${file}`).toBe(true);
      }
    }
  });
});

describe("SSRF Protection (validateReplayUrl)", () => {
  it("allows valid public http and https URLs", () => {
    expect(validateReplayUrl("https://hooks.slack.com/services/T00/B00/XX", "weir.dev").ok).toBe(
      true,
    );
    expect(validateReplayUrl("http://api.acme.org:8080/webhook?v=1", "weir.dev").ok).toBe(true);
  });

  it("rejects non-http/https schemes and embedded credentials", () => {
    expect(validateReplayUrl("file:///etc/passwd").ok).toBe(false);
    expect(validateReplayUrl("ftp://example.com/file").ok).toBe(false);
    expect(validateReplayUrl("https://user:pass@example.com/hook").ok).toBe(false);
    expect(validateReplayUrl("https://token@example.com/hook").ok).toBe(false);
  });

  it("rejects localhost, .local, and own hostname", () => {
    expect(validateReplayUrl("http://localhost:3000/hook").ok).toBe(false);
    expect(validateReplayUrl("http://sub.localhost/hook").ok).toBe(false);
    expect(validateReplayUrl("http://printer.local/hook").ok).toBe(false);
    expect(validateReplayUrl("https://my-weir.workers.dev/i/abc", "my-weir.workers.dev").ok).toBe(
      false,
    );
  });

  it("rejects loopback, private, metadata, and multicast IPv4 literals", () => {
    for (const ip of [
      "http://127.0.0.1/",
      "http://127.1.2.3:8080/",
      "http://0.0.0.0/",
      "http://10.0.0.1/",
      "http://172.16.0.1/",
      "http://172.31.255.254/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://100.64.0.1/",
      "http://224.0.0.1/",
      "http://2130706433/",
      "http://0x7f000001/",
    ]) {
      expect(validateReplayUrl(ip).ok, `Expected ${ip} to be blocked`).toBe(false);
    }
    expect(validateReplayUrl("http://172.32.0.1/").ok).toBe(true);
    expect(validateReplayUrl("http://8.8.8.8/").ok).toBe(true);
  });

  it("rejects loopback, ULA, link-local, multicast, and IPv4-mapped IPv6 literals", () => {
    for (const ip of [
      "http://[::1]/",
      "http://[::]/",
      "http://[fc00::1]/",
      "http://[fd12:3456::1]/",
      "http://[fe80::1]/",
      "http://[ff02::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:169.254.169.254]/",
      "http://[::ffff:10.0.0.5]/",
    ]) {
      expect(validateReplayUrl(ip).ok, `Expected ${ip} to be blocked`).toBe(false);
    }
    expect(validateReplayUrl("http://[2606:4700:4700::1111]/").ok).toBe(true);
  });
});
