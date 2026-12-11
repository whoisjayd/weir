// Fails when the gzipped JS and CSS in the built dashboard exceed the budget.
// Usage: node scripts/check-bundle-size.mjs [dir] [budgetKiB]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const dir = process.argv[2] ?? "dist/client";
const budgetKiB = Number(process.argv[3] ?? 250);

if (!Number.isFinite(budgetKiB) || budgetKiB <= 0) {
  console.error(`Invalid budget "${process.argv[3]}". Pass a number of KiB, for example 250.`);
  process.exit(2);
}

function* walk(root) {
  for (const name of readdirSync(root)) {
    const full = join(root, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

let files;
try {
  files = [...walk(dir)].filter((f) => [".js", ".css"].includes(extname(f)));
} catch {
  console.error(`Cannot read "${dir}". Run "npm run build" first.`);
  process.exit(2);
}

if (files.length === 0) {
  console.error(`No .js or .css files found in "${dir}".`);
  process.exit(2);
}

let total = 0;
for (const file of files) {
  const gz = gzipSync(readFileSync(file), { level: 9 }).length;
  total += gz;
  console.log(`${(gz / 1024).toFixed(1).padStart(8)} KiB  ${relative(dir, file)}`);
}

const totalKiB = total / 1024;
console.log(
  `${totalKiB.toFixed(1).padStart(8)} KiB  total gzipped JS and CSS (budget ${budgetKiB} KiB)`,
);

if (totalKiB > budgetKiB) {
  console.error(`Over budget by ${(totalKiB - budgetKiB).toFixed(1)} KiB.`);
  process.exit(1);
}
