import { InterruptedError } from "./errors.ts";
import type { Io } from "./io.ts";

const MAX_STDIN_BYTES = 64 * 1024;

/** Reads one line from the terminal. Characters are not echoed when `hidden`. Writes to stderr. */
export function promptLine(io: Io, question: string, hidden: boolean): Promise<string> {
  const { stdin, stderr } = io;
  return new Promise((resolve, reject) => {
    let buffer = "";
    stderr.write(question);
    stdin.setRawMode?.(true);
    stdin.setEncoding?.("utf8");
    stdin.resume?.();

    const finish = (settle: () => void): void => {
      stdin.off("data", onData);
      io.signal.removeEventListener("abort", onAbort);
      stdin.setRawMode?.(false);
      stdin.pause?.();
      stderr.write("\n");
      settle();
    };
    const onAbort = (): void => finish(() => reject(new InterruptedError()));
    const onData = (chunk: string | Uint8Array): void => {
      for (const ch of String(chunk)) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          finish(() => resolve(buffer));
          return;
        }
        // Raw mode turns Ctrl+C into a plain character instead of SIGINT.
        if (ch === "\u0003") {
          finish(() => reject(new InterruptedError()));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (buffer.length > 0 && !hidden) stderr.write("\b \b");
          buffer = [...buffer].slice(0, -1).join("");
          continue;
        }
        if (ch < " ") continue;
        buffer += ch;
        if (!hidden) stderr.write(ch);
      }
    };
    stdin.on("data", onData);
    io.signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Reads piped stdin to the end (capped), for `echo $TOKEN | weir login`. */
export async function readStdin(io: Io): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of io.stdin) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
    size += buf.length;
    if (size > MAX_STDIN_BYTES) break;
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}
