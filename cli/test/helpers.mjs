import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

/** A fake stdin: a TTY-like stream when `tty`, otherwise a pipe carrying `text`. */
export function fakeStdin({ text = "", tty = false, typed } = {}) {
  const stream = Readable.from(tty ? [] : [text]);
  stream.isTTY = tty;
  if (tty) {
    stream.isRaw = false;
    stream.setRawMode = (mode) => {
      stream.isRaw = mode;
    };
    // Simulates the user typing: emit chunks once someone listens for "data".
    stream.on("newListener", (event) => {
      if (event === "data" && typed) {
        const chunks = [...typed];
        setImmediate(() => {
          for (const chunk of chunks) stream.emit("data", chunk);
        });
      }
    });
  }
  return stream;
}

export function memStream({ tty = false, columns } = {}) {
  const chunks = [];
  return {
    isTTY: tty,
    columns,
    write(chunk) {
      chunks.push(String(chunk));
      return true;
    },
    text: () => chunks.join(""),
  };
}

/**
 * Builds an in-process Io. By default: piped (non-TTY) streams, an empty temp home, and no
 * colour-related env vars so tests are independent of the machine running them.
 */
export function makeIo({
  env = {},
  stdoutTty = false,
  stderrTty = false,
  columns,
  stdin = fakeStdin(),
  platform = process.platform,
  cwd,
  home,
  ...rest
} = {}) {
  const temp = home ? undefined : mkdtempSync(join(tmpdir(), "weir-cli-test-"));
  const homedir = home ?? temp;
  const controller = new AbortController();
  const stdout = memStream({ tty: stdoutTty, columns });
  const stderr = memStream({ tty: stderrTty });
  const io = {
    stdout,
    stderr,
    stdin,
    env: {
      APPDATA: join(homedir, "AppData", "Roaming"),
      XDG_CONFIG_HOME: join(homedir, ".config"),
      ...env,
    },
    platform,
    cwd: cwd ?? homedir,
    homedir,
    fetch: globalThis.fetch,
    WebSocket: globalThis.WebSocket,
    signal: controller.signal,
    random: () => 0.5,
    now: Date.now,
    ...rest,
  };
  return {
    io,
    controller,
    home: homedir,
    out: () => stdout.text(),
    err: () => stderr.text(),
    cleanup: () => temp && rmSync(temp, { recursive: true, force: true }),
  };
}

export const ANSI = { test: (s) => String(s).includes("\u001b[") };
