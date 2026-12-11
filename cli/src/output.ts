import type { GlobalFlags } from "./args.ts";
import type { Io, OutStream } from "./io.ts";

export const DEFAULT_COLUMNS = 80;
const ELLIPSIS = "…";

/**
 * Colour policy. Precedence: --no-color, --json/--plain, NO_COLOR (any value), FORCE_COLOR
 * (anything but "0"/"false"/empty), TERM=dumb, then whether the stream is a TTY.
 */
export function colorEnabled(
  stream: OutStream,
  env: Record<string, string | undefined>,
  flags: Pick<GlobalFlags, "noColor" | "json" | "plain">,
): boolean {
  if (flags.noColor || flags.json || flags.plain) return false;
  if (env.NO_COLOR !== undefined) return false;
  const force = env.FORCE_COLOR;
  if (force !== undefined && force !== "" && force !== "0" && force !== "false") return true;
  if (env.TERM === "dumb") return false;
  return stream.isTTY === true;
}

export type Style = "bold" | "dim" | "red" | "green" | "yellow" | "cyan";
const CODES: Record<Style, [number, number]> = {
  bold: [1, 22],
  dim: [2, 22],
  red: [31, 39],
  green: [32, 39],
  yellow: [33, 39],
  cyan: [36, 39],
};

export type Painter = (style: Style, text: string) => string;

export function makePainter(enabled: boolean): Painter {
  if (!enabled) return (_style, text) => text;
  return (style, text) => {
    const [open, close] = CODES[style];
    return `\u001b[${open}m${text}\u001b[${close}m`;
  };
}

/** Removes terminal control characters from untrusted text (webhook paths, header values, names). */
export function sanitize(text: string): string {
  return text.replace(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the point is to strip them
    /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
    " ",
  );
}

/** Like sanitize, but keeps line breaks so multi-line messages stay readable. */
export function sanitizeLines(text: string): string {
  return text.split(/\r?\n/).map(sanitize).join("\n");
}

export function visibleLength(text: string): number {
  return [...text].length;
}

/** Truncates to `max` code points, ending with an ellipsis when something was cut. */
export function truncate(text: string, max: number): string {
  const chars = [...text];
  if (chars.length <= max) return text;
  if (max <= 0) return "";
  if (max === 1) return ELLIPSIS;
  return chars.slice(0, max - 1).join("") + ELLIPSIS;
}

export interface Column {
  header: string;
  /** Flexible columns shrink (with an ellipsis) when the table is wider than the terminal. */
  flex?: boolean;
  align?: "left" | "right";
}

const GAP = 2;
const MIN_FLEX = 6;

/**
 * Lays out a table that fits `width` columns. Cells never wrap: flexible columns are truncated
 * with an ellipsis first, and as a last resort the whole line is cut. Returns plain strings
 * (cells already sanitised) so callers can colour after layout if they want.
 */
export function renderTable(columns: Column[], rows: string[][], width: number): string[] {
  const clean = rows.map((row) => row.map((cell) => sanitize(cell)));
  const widths = columns.map((col, i) =>
    Math.max(visibleLength(col.header), ...clean.map((row) => visibleLength(row[i] ?? ""))),
  );
  const total = () => widths.reduce((a, b) => a + b, 0) + GAP * (columns.length - 1);

  while (total() > width) {
    let pick = -1;
    for (let i = 0; i < columns.length; i++) {
      if (columns[i]?.flex && (widths[i] as number) > MIN_FLEX) {
        if (pick === -1 || (widths[i] as number) > (widths[pick] as number)) pick = i;
      }
    }
    if (pick === -1) break;
    widths[pick] = Math.max(MIN_FLEX, (widths[pick] as number) - (total() - width));
  }

  const fmt = (cells: string[]): string => {
    const line = cells
      .map((cell, i) => {
        const w = widths[i] as number;
        const text = truncate(cell, w);
        const pad = " ".repeat(Math.max(0, w - visibleLength(text)));
        return columns[i]?.align === "right" ? pad + text : text + pad;
      })
      .join(" ".repeat(GAP))
      .trimEnd();
    return truncate(line, width);
  };
  return [fmt(columns.map((c) => c.header)), ...clean.map(fmt)];
}

/** Writers bound to the policy for one invocation. stdout carries data, stderr everything else. */
export class Ui {
  readonly outColor: Painter;
  readonly errColor: Painter;
  readonly width: number;
  /** True once a colour or raw-mode change was made that restoreTerminal must undo. */
  private styled = false;

  constructor(
    private readonly io: Io,
    readonly flags: GlobalFlags,
  ) {
    const out = colorEnabled(io.stdout, io.env, flags);
    const err = colorEnabled(io.stderr, io.env, flags);
    this.styled = out || err;
    this.outColor = makePainter(out);
    this.errColor = makePainter(err);
    const cols = io.stdout.columns;
    this.width = typeof cols === "number" && cols > 0 ? cols : DEFAULT_COLUMNS;
  }

  get json(): boolean {
    return this.flags.json;
  }

  get plain(): boolean {
    return this.flags.plain;
  }

  /** Prompts are only allowed on a terminal and never with --json. */
  get interactive(): boolean {
    return !this.flags.json && this.io.stdin.isTTY === true;
  }

  /** Data line on stdout. */
  data(line: string): void {
    this.io.stdout.write(`${line}\n`);
  }

  /** One JSON record on stdout (NDJSON when called repeatedly). */
  record(value: unknown): void {
    this.data(JSON.stringify(value));
  }

  /** Progress or status on stderr. Silenced by --quiet only (stdout is what --json changes). */
  info(message: string): void {
    if (this.flags.quiet) return;
    this.io.stderr.write(`${sanitizeLines(message)}\n`);
  }

  /** Warnings always reach stderr, even with --quiet. */
  warn(message: string): void {
    this.io.stderr.write(`${this.errColor("yellow", "warning:")} ${sanitizeLines(message)}\n`);
  }

  error(message: string): void {
    this.io.stderr.write(`${this.errColor("red", "error:")} ${sanitizeLines(message)}\n`);
  }

  /** -v: diagnostic line on stderr. `level` 1 is -v, 2 is -vv. */
  debug(message: string, level = 1): void {
    if (this.flags.verbose >= level) {
      this.io.stderr.write(`${this.errColor("dim", sanitizeLines(message))}\n`);
    }
  }

  /**
   * Leaves the terminal as we found it: leaves raw mode, shows the cursor, resets colours.
   * Safe to call more than once and from signal handlers.
   */
  restoreTerminal(): void {
    const { stdin, stderr } = this.io;
    if (stdin.isRaw && stdin.setRawMode) stdin.setRawMode(false);
    if (stderr.isTTY && this.styled) stderr.write("\u001b[?25h\u001b[0m");
  }
}
