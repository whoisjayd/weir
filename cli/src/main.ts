import { homedir } from "node:os";
import { run } from "./cli.ts";
import "./commands/index.ts";
import { EXIT } from "./errors.ts";
import type { InStream } from "./io.ts";

const controller = new AbortController();
let brokenPipe = false;

// First Ctrl+C: ask everything to wind down (sockets closed, terminal restored, exit 130).
// Second Ctrl+C: leave immediately.
process.on("SIGINT", () => {
  if (controller.signal.aborted) process.exit(EXIT.interrupted);
  controller.abort();
  if (process.stderr.isTTY) process.stderr.write("\n");
});

// `weir tail | head -n 3`: the reader going away is not an error.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") {
    brokenPipe = true;
    controller.abort();
  } else {
    throw error;
  }
});

const code = await run(process.argv.slice(2), {
  stdout: process.stdout,
  stderr: process.stderr,
  stdin: process.stdin as unknown as InStream,
  env: process.env,
  platform: process.platform,
  cwd: process.cwd(),
  homedir: homedir(),
  fetch: globalThis.fetch,
  WebSocket: globalThis.WebSocket,
  signal: controller.signal,
  random: Math.random,
  now: Date.now,
});

const finalCode = brokenPipe ? EXIT.ok : code;
process.exitCode = finalCode;
// Let buffered stdout drain, then leave even if a stray handle (stdin, keep-alive socket) lingers.
process.stdout.write("", () => process.exit(finalCode));
