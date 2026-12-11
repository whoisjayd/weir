import { ApiClient } from "../api.ts";
import type { CommandContext } from "../cli.ts";
import { loadConfig, normalizeUrl, saveUserConfig, warnIfCleartext } from "../config.ts";
import { CliError, EXIT, UsageError } from "../errors.ts";
import { promptLine, readStdin } from "../prompt.ts";

export async function loginCommand(ctx: CommandContext): Promise<void> {
  const { io, ui } = ctx;
  if (ctx.positionals.length > 0)
    throw new UsageError(`Unexpected argument "${ctx.positionals[0]}".`);

  const config = await loadConfig(io, ui, ctx.urlFlag);

  // A project file is untrusted (it may come from a cloned repository): never send a typed token
  // to a URL that only a .weir.json named.
  let url = config.urlSource === "project" ? undefined : config.url;
  if (config.urlSource === "project") {
    ui.warn("Ignoring the URL from .weir.json for login. Pass --url explicitly.");
  }
  if (!url) {
    if (!ui.interactive) {
      throw new CliError(EXIT.auth, "No server URL is configured.", {
        fix: "Pass --url <url> or set WEIR_URL.",
      });
    }
    url = normalizeUrl(await promptLine(io, "Weir URL: ", false), "The URL", EXIT.auth);
  }

  let token: string;
  if (io.stdin.isTTY) {
    if (!ui.interactive) {
      throw new CliError(EXIT.auth, "Cannot prompt for the token with --json.", {
        fix: "Pipe it instead: echo $TOKEN | weir login --url <url> --json",
      });
    }
    token = (await promptLine(io, "Admin token (hidden): ", true)).trim();
  } else {
    token = ((await readStdin(io)).split(/\r?\n/).find((line) => line.trim() !== "") ?? "").trim();
    // CI has no TTY and often no piped input; the documented env var is the next best source.
    if (!token) token = (io.env.WEIR_TOKEN ?? "").trim();
  }
  if (!token) {
    throw new CliError(EXIT.auth, "No token was provided.", {
      fix: "Pipe the token on stdin: echo $TOKEN | weir login --url <url>",
    });
  }

  warnIfCleartext(ui, url);
  const client = new ApiClient(io, ui, { url, token });
  const verified = await client.get<{ ok?: boolean; limits?: unknown }>("/auth/verify");
  if (verified.ok !== true) {
    throw new CliError(EXIT.auth, "The server did not confirm the token.", {
      fix: `Check the server URL (${url}).`,
    });
  }

  const file = await saveUserConfig(io, { url, token });

  if (ui.json) ui.record({ ok: true, url, configPath: file, limits: verified.limits });
  else if (ui.plain) ui.data(["ok", url, file].join("\t"));
  else ui.info(`Logged in to ${url}\nSaved to ${file}`);
}
