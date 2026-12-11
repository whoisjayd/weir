// Bundles the CLI into one zero-dependency file. Shared constants and types come from ../src/shared,
// so this package builds inside the repository (the published artifact is only dist/weir.js).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  define: { __WEIR_VERSION__: JSON.stringify(version) },
  logLevel: "warning",
};

await build({
  ...common,
  entryPoints: [here("./src/main.ts")],
  outfile: here("./dist/weir.js"),
  banner: { js: "#!/usr/bin/env node" },
});

// Library entry used by the tests to drive the CLI in-process. Not shipped.
await build({ ...common, entryPoints: [here("./src/index.ts")], outfile: here("./dist/lib.js") });
