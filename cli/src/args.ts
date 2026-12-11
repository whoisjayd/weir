import { UsageError } from "./errors.ts";

export const COMMANDS = ["login", "inboxes", "events", "tail", "forward"] as const;
export type CommandName = (typeof COMMANDS)[number];

export interface GlobalFlags {
  url: string | undefined;
  json: boolean;
  plain: boolean;
  noColor: boolean;
  quiet: boolean;
  verbose: number;
  help: boolean;
  version: boolean;
}

export interface Parsed {
  command: CommandName | undefined;
  positionals: string[];
  flags: GlobalFlags;
  /** Command-specific `--name value` options, keyed without dashes. */
  options: Record<string, string | boolean>;
}

type OptionKind = "string" | "boolean";

/** Command-specific options. Global flags are accepted by every command. */
const COMMAND_OPTIONS: Record<CommandName, Record<string, OptionKind>> = {
  login: {},
  inboxes: {},
  events: { limit: "string", before: "string" },
  tail: {},
  forward: { to: "string", "preserve-path": "boolean" },
};

/** Flags that would carry the admin token. Never accepted: it would leak via history and `ps`. */
const TOKEN_FLAG = /^--(?:admin-)?(?:token|password|secret)(?:=|$)/i;

export function tokenFlagError(): UsageError {
  return new UsageError(
    "The admin token cannot be passed as a flag: it would leak into shell history and process lists.",
    "Run `weir login` (reads the token from a hidden prompt or stdin), or set WEIR_TOKEN.",
  );
}

export function parseArgs(argv: readonly string[]): Parsed {
  const flags: GlobalFlags = {
    url: undefined,
    json: false,
    plain: false,
    noColor: false,
    quiet: false,
    verbose: 0,
    help: false,
    version: false,
  };
  const options: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  let command: CommandName | undefined;
  let onlyPositionals = false;

  const known = (): Record<string, OptionKind> => (command ? COMMAND_OPTIONS[command] : {});

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;

    if (onlyPositionals || arg === "-" || !arg.startsWith("-")) {
      if (command === undefined && positionals.length === 0) {
        if (!(COMMANDS as readonly string[]).includes(arg)) {
          throw new UsageError(`Unknown command "${arg}".`);
        }
        command = arg as CommandName;
      } else {
        positionals.push(arg);
      }
      continue;
    }

    if (arg === "--") {
      onlyPositionals = true;
      continue;
    }

    if (TOKEN_FLAG.test(arg)) throw tokenFlagError();

    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      const inline = eq === -1 ? undefined : arg.slice(eq + 1);
      const takeValue = (): string => {
        if (inline !== undefined) return inline;
        const next = argv[i + 1];
        if (next === undefined || (next.startsWith("-") && next !== "-")) {
          throw new UsageError(`Option --${name} needs a value.`);
        }
        i++;
        return next;
      };
      const noValue = (): void => {
        if (inline !== undefined) throw new UsageError(`Option --${name} does not take a value.`);
      };
      switch (name) {
        case "url":
          flags.url = takeValue();
          continue;
        case "json":
          noValue();
          flags.json = true;
          continue;
        case "plain":
          noValue();
          flags.plain = true;
          continue;
        case "no-color":
          noValue();
          flags.noColor = true;
          continue;
        case "quiet":
          noValue();
          flags.quiet = true;
          continue;
        case "verbose":
          noValue();
          flags.verbose++;
          continue;
        case "help":
          noValue();
          flags.help = true;
          continue;
        case "version":
          noValue();
          flags.version = true;
          continue;
      }
      const kind = known()[name];
      if (kind === "boolean") {
        noValue();
        options[name] = true;
      } else if (kind === "string") {
        options[name] = takeValue();
      } else {
        throw new UsageError(
          `Unknown option --${name}${command ? ` for \`weir ${command}\`` : ""}.`,
        );
      }
      continue;
    }

    // Short flags, possibly clustered: -qvv
    for (const ch of arg.slice(1)) {
      switch (ch) {
        case "q":
          flags.quiet = true;
          break;
        case "v":
          flags.verbose++;
          break;
        case "h":
          flags.help = true;
          break;
        case "V":
          flags.version = true;
          break;
        default:
          throw new UsageError(`Unknown option -${ch}.`);
      }
    }
  }

  if (flags.json && flags.plain) throw new UsageError("Use either --json or --plain, not both.");
  return { command, positionals, flags, options };
}
