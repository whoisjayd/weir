import assert from "node:assert/strict";
import { test } from "node:test";
import { VERSION } from "../dist/lib.js";

test("bundle exposes a version", () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+/);
});
