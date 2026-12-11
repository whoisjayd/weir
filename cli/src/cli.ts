import { type CommandName, parseArgs } from "./args.ts";
import { CliError, EXIT, InterruptedError, UsageError } from "./errors.ts";
import { commandHelp } from "./help.ts";
import type { Io } from "./io.ts";
import { sanitizeLines, Ui } from "./output.ts";
import { VERSION } from "./version.ts";

export interface CommandContext {
  io: Io;
  ui: Ui;
  positionals: string[];
  options: Record<string, string | boolean>;
  /** The --url flag, if given. */
  urlFlag: string | undefined;
}

export type CommandHandler = (ctx: CommandContext) => Promise<void>;

/** Filled in by commands/index.ts so this module stays free of command code. */
export const handlers: Partial<Record<CommandName, CommandHandler>> = {};

function describe(error: unknown): { exit: number; fix?: string; message: string } {
  if (error instanceof CliError) {
    return error.fix === undefined
      ? { exit: error.exit, message: error.message }
      : { exit: error.exit, fix: error.fix, message: error.message };
  }
  const message = error instanceof Error ? error.message : String(error);
  return {
    exit: EXIT.unexpected,
    fix: "This is a bug in weir. Re-run with -v and report it.",
    message,
  };
}

/** Runs one CLI invocation and returns the process exit code. Never calls process.exit. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  let ui: Ui | undefined;
  try {
    const parsed = parseArgs(argv);
    ui = new Ui(io, parsed.flags);

    if (parsed.flags.version) {
      ui.data(VERSION);
      return EXIT.ok;
    }
    if (parsed.flags.help) {
      ui.data(commandHelp(parsed.command));
      return EXIT.ok;
    }
    if (parsed.command === undefined) {
      throw new UsageError("Missing command.");
    }
    const handler = handlers[parsed.command];
    if (!handler) throw new Error(`Command ${parsed.command} is not available.`);
    await handler({
      io,
      ui,
      positionals: parsed.positionals,
      options: parsed.options,
      urlFlag: parsed.flags.url,
    });
    return io.signal.aborted ? EXIT.interrupted : EXIT.ok;
  } catch (error) {
    if (io.signal.aborted || error instanceof InterruptedError) return EXIT.interrupted;
    const { exit, fix, message } = describe(error);
    const out = ui ?? new Ui(io, parseSafeFlags(argv));
    if (fix) {
      out.error(fix);
      io.stderr.write(`  ${sanitizeLines(message)}\n`);
    } else {
      out.error(message);
    }
    if (exit === EXIT.unexpected && out.flags.verbose > 0 && error instanceof Error) {
      io.stderr.write(`${error.stack ?? ""}\n`);
    }
    return exit;
  } finally {
    ui?.restoreTerminal();
  }
}

/** Best effort flags for rendering a parse error (the parse itself failed). */
function parseSafeFlags(argv: readonly string[]): Ui["flags"] {
  return {
    url: undefined,
    json: false,
    plain: false,
    noColor: argv.includes("--no-color"),
    quiet: false,
    verbose: 0,
    help: false,
    version: false,
  };
}
