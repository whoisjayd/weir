import { ApiClient } from "../api.ts";
import type { CommandContext } from "../cli.ts";
import { loadConfig, type ResolvedConfig, requireAuth, warnIfCleartext } from "../config.ts";
import { CliError, EXIT, UsageError } from "../errors.ts";

export interface Connection {
  client: ApiClient;
  url: string;
  token: string;
  config: ResolvedConfig;
}

export async function connect(ctx: CommandContext): Promise<Connection> {
  const config = await loadConfig(ctx.io, ctx.ui, ctx.urlFlag);
  const { url, token } = requireAuth(config);
  warnIfCleartext(ctx.ui, url);
  return { client: new ApiClient(ctx.io, ctx.ui, { url, token }), url, token, config };
}

/** The inbox id from the first positional, else the project file default. */
export function inboxArg(ctx: CommandContext, config: ResolvedConfig, maxPositionals = 1): string {
  if (ctx.positionals.length > maxPositionals) {
    throw new UsageError(`Unexpected argument "${ctx.positionals[maxPositionals]}".`);
  }
  const id = ctx.positionals[0] ?? config.inbox;
  if (!id) {
    throw new CliError(EXIT.usage, "Missing <inbox> argument.", {
      fix: 'Pass an inbox id (see `weir inboxes`) or set "inbox" in .weir.json.',
    });
  }
  return id;
}

/** Guards a response field the command is about to iterate; a wrong shape means a wrong server. */
export function expectArray<T>(value: unknown, field: string, url: string): T[] {
  if (!Array.isArray(value)) {
    throw new CliError(EXIT.auth, `The response has no "${field}" list.`, {
      fix: `This does not look like a Weir server. Check the server URL (${url}).`,
    });
  }
  return value as T[];
}
