import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "weir-client-"));

/** Strings that appear in the bundle as text, never as something the browser fetches. */
const ALLOWED = [
  /^http:\/\/localhost[:/]/,
  /^https:\/\/example\.com/,
  /^http:\/\/www\.w3\.org\//,
  /^https:\/\/deploy\.workers\.cloudflare\.com\//,
  /^https:\/\/developers\.cloudflare\.com\//,
  // React's production build only prints this link inside its minified error messages.
  /^https:\/\/react\.dev\/errors/,
];

function listFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

describe("client build", () => {
  it("contains no external http(s) URLs beyond the allowed namespace strings", async () => {
    // Vitest sets NODE_ENV=test, which would bundle React's development build.
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await build({
        root: ROOT,
        logLevel: "silent",
        mode: "production",
        build: { outDir, emptyOutDir: true },
      });
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
    const files = listFiles(outDir).filter((f) => /\.(js|css|html)$/.test(f));
    expect(files.length).toBeGreaterThan(1);

    const offenders: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const url of text.match(/https?:\/\/[^\s"'`)<>\\]+/gi) ?? []) {
        if (!ALLOWED.some((pattern) => pattern.test(url))) {
          offenders.push(`${path.basename(file)}: ${url}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  }, 60_000);
});
