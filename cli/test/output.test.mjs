import assert from "node:assert/strict";
import { test } from "node:test";
import { colorEnabled, renderTable, sanitize, truncate } from "../dist/lib.js";

const flags = { noColor: false, json: false, plain: false };
const tty = { isTTY: true };
const pipe = { isTTY: false };

test("colour matrix: TTY, pipe, NO_COLOR, FORCE_COLOR, TERM=dumb, --no-color", () => {
  const cases = [
    [tty, {}, flags, true],
    [pipe, {}, flags, false],
    [tty, { NO_COLOR: "1" }, flags, false],
    [tty, { NO_COLOR: "" }, flags, false], // any value, even empty
    [pipe, { FORCE_COLOR: "1" }, flags, true],
    [pipe, { FORCE_COLOR: "0" }, flags, false],
    [tty, { TERM: "dumb" }, flags, false],
    [pipe, { FORCE_COLOR: "1", TERM: "dumb" }, flags, true],
    [pipe, { FORCE_COLOR: "1", NO_COLOR: "1" }, flags, false],
    [tty, {}, { ...flags, noColor: true }, false],
    [pipe, { FORCE_COLOR: "1" }, { ...flags, noColor: true }, false],
    [tty, {}, { ...flags, json: true }, false],
    [tty, {}, { ...flags, plain: true }, false],
  ];
  for (const [stream, env, f, expected] of cases) {
    assert.equal(colorEnabled(stream, env, f), expected, JSON.stringify({ stream, env, f }));
  }
});

test("truncate ends with an ellipsis and counts code points", () => {
  assert.equal(truncate("abcdef", 6), "abcdef");
  assert.equal(truncate("abcdef", 4), "abc…");
  assert.equal(truncate("abcdef", 1), "…");
  assert.equal(truncate("a\u{1F600}b\u{1F600}c", 3), "a\u{1F600}…");
});

test("sanitize strips terminal control characters from untrusted text", () => {
  assert.equal(sanitize("a\u001b[31mred\u0007\tb\r\n"), "a [31mred  b  ");
});

test("tables shrink flex columns, keep ids whole, and never exceed the width", () => {
  const cols = [
    { header: "ID" },
    { header: "NAME", flex: true },
    { header: "EVENTS", align: "right" },
  ];
  const rows = [["abcdefghijklmnopqrstuvw.xyz", "a very long inbox name indeed", "12"]];
  for (const width of [80, 50, 40, 30, 20, 10]) {
    const lines = renderTable(cols, rows, width);
    for (const line of lines) assert.ok([...line].length <= width, `${width}: ${line}`);
  }
  const lines = renderTable(cols, rows, 50);
  assert.match(lines[1], /^abcdefghijklmnopqrstuvw\.xyz /);
  assert.match(lines[1], /…/);
  assert.equal(renderTable(cols, rows, 200)[1].includes("…"), false);
});

test("sanitize also strips bidi and line-separator format characters", () => {
  assert.equal(sanitize("a\u202eb\u2066c\u2028d\u200fe"), "a b c d e");
});
