import assert from "node:assert/strict";
import { test } from "node:test";
import { parseArgs } from "../dist/lib.js";

test("parses command, positionals and global flags in any order", () => {
  const p = parseArgs([
    "-vv",
    "events",
    "inbox1",
    "--limit",
    "5",
    "--url=http://x",
    "--json",
    "-q",
  ]);
  assert.equal(p.command, "events");
  assert.deepEqual(p.positionals, ["inbox1"]);
  assert.equal(p.flags.verbose, 2);
  assert.equal(p.flags.json, true);
  assert.equal(p.flags.quiet, true);
  assert.equal(p.flags.url, "http://x");
  assert.equal(p.options.limit, "5");
});

test("clustered short flags and repeated verbose", () => {
  const p = parseArgs(["inboxes", "-qvv", "-v"]);
  assert.equal(p.flags.quiet, true);
  assert.equal(p.flags.verbose, 3);
});

test("boolean command options and `--` for ids that start with a dash", () => {
  const p = parseArgs([
    "forward",
    "--to",
    "http://localhost:1",
    "--preserve-path",
    "--",
    "-abc.def",
  ]);
  assert.equal(p.options["preserve-path"], true);
  assert.deepEqual(p.positionals, ["-abc.def"]);
});

test("rejects unknown commands, options and missing values", () => {
  assert.throws(() => parseArgs(["nope"]), /Unknown command/);
  assert.throws(() => parseArgs(["inboxes", "--wat"]), /Unknown option --wat/);
  assert.throws(() => parseArgs(["events", "--limit"]), /needs a value/);
  assert.throws(() => parseArgs(["inboxes", "--json=1"]), /does not take a value/);
  assert.throws(() => parseArgs(["inboxes", "--json", "--plain"]), /either --json or --plain/);
});
