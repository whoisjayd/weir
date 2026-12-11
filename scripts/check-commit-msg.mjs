// Enforces: one line, `type(scope): imperative summary`, lowercase, no trailing period, <= 72 chars.
import { readFileSync } from "node:fs";

const TYPES = ["feat", "fix", "docs", "test", "refactor", "perf", "build", "ci", "chore"];
const raw = readFileSync(process.argv[2], "utf8").replace(/\r/g, "");
const lines = raw.split("\n").filter((l) => !l.startsWith("#"));
const message = lines.join("\n").trim();
const pattern = new RegExp(`^(${TYPES.join("|")})(\\([a-z0-9-]+\\))?: [^A-Z\\n]+[^.\\n]$`);

const problems = [];
if (message.includes("\n")) problems.push("must be a single line (no body or trailers)");
if (message.length > 72) problems.push(`must be 72 characters or fewer (is ${message.length})`);
if (!pattern.test(message)) {
  problems.push(`must match "type(scope): lowercase summary" with type one of ${TYPES.join(", ")}`);
}
if (problems.length > 0) {
  console.error(`Invalid commit message "${message.split("\n")[0]}":`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
