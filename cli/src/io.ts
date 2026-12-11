export interface OutStream {
  write(chunk: string): unknown;
  isTTY?: boolean;
  columns?: number;
}

export interface InStream extends AsyncIterable<string | Uint8Array> {
  isTTY?: boolean;
  isRaw?: boolean;
  setRawMode?(mode: boolean): unknown;
  setEncoding?(encoding: BufferEncoding): unknown;
  on(event: "data", listener: (chunk: string | Uint8Array) => void): unknown;
  off(event: "data", listener: (chunk: string | Uint8Array) => void): unknown;
  resume?(): unknown;
  pause?(): unknown;
}

/** Everything the CLI touches in the outside world, injectable so tests run in-process. */
export interface Io {
  stdout: OutStream;
  stderr: OutStream;
  stdin: InStream;
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
  cwd: string;
  homedir: string;
  fetch: typeof fetch;
  WebSocket: typeof WebSocket;
  /** Aborted on Ctrl+C. */
  signal: AbortSignal;
  random: () => number;
  now: () => number;
}
