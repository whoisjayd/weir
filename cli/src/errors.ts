/** Stable process exit codes. Documented in `weir --help`; changing one is a breaking change. */
export const EXIT = {
  ok: 0,
  unexpected: 1,
  usage: 2,
  auth: 3,
  server: 4,
  notFound: 5,
  rateLimited: 6,
  interrupted: 130,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

export interface CliErrorOptions {
  /** What the user should do next. Shown first. */
  fix?: string;
  cause?: unknown;
}

/** An error that is already phrased for the user. `message` is the detail, `fix` the next step. */
export class CliError extends Error {
  readonly exit: ExitCode;
  readonly fix: string | undefined;

  constructor(exit: ExitCode, message: string, options: CliErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "CliError";
    this.exit = exit;
    this.fix = options.fix;
  }
}

export class UsageError extends CliError {
  constructor(message: string, fix?: string) {
    super(
      EXIT.usage,
      fix ? message : `${message} Run \`weir --help\` for usage.`,
      fix ? { fix } : {},
    );
    this.name = "UsageError";
  }
}

/** Thrown when the user pressed Ctrl+C (or the signal was aborted) to unwind to the top level. */
export class InterruptedError extends CliError {
  constructor() {
    super(EXIT.interrupted, "Interrupted.");
    this.name = "InterruptedError";
  }
}
