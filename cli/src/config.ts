import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { CliError, EXIT } from "./errors.ts";
import type { Io } from "./io.ts";
import type { Ui } from "./output.ts";

export type Source = "flag" | "env" | "project" | "user";

export interface ResolvedConfig {
  url: string | undefined;
  token: string | undefined;
  /** Default inbox from the project file. */
  inbox: string | undefined;
  urlSource: Source | undefined;
  tokenSource: Source | undefined;
  /** Origin the stored token was issued for (user config only). */
  tokenOrigin: string | undefined;
}

export function originOf(url: string): string {
  return new URL(url).origin;
}

export const PROJECT_FILE = ".weir.json";

function pathFor(platform: NodeJS.Platform): typeof path.posix {
  return platform === "win32" ? path.win32 : path.posix;
}

/**
 * Where `weir login` stores the URL and token.
 * Windows: %APPDATA%\weir\config.json. Elsewhere: $XDG_CONFIG_HOME/weir/config.json, falling
 * back to ~/.config/weir/config.json.
 */
export function userConfigPath(io: Pick<Io, "env" | "platform" | "homedir">): string {
  const p = pathFor(io.platform);
  if (io.platform === "win32") {
    const appData = io.env.APPDATA || p.join(io.homedir, "AppData", "Roaming");
    return p.join(appData, "weir", "config.json");
  }
  const xdg = io.env.XDG_CONFIG_HOME;
  const base = xdg && p.isAbsolute(xdg) ? xdg : p.join(io.homedir, ".config");
  return p.join(base, "weir", "config.json");
}

/** Validates and normalises a server URL (http or https, no credentials, no query or fragment). */
export function normalizeUrl(raw: string, origin: string, exit: 2 | 3 = EXIT.auth): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new CliError(exit, `${origin} is not a valid URL: "${raw}".`, {
      fix: "Use a full URL such as https://weir.example.workers.dev.",
    });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new CliError(exit, `${origin} must be an http or https URL, got "${url.protocol}".`, {
      fix: "Use a full URL such as https://weir.example.workers.dev.",
    });
  }
  if (url.username || url.password) {
    throw new CliError(exit, `${origin} must not contain credentials.`, {
      fix: "Remove user:password@ from the URL. The token is stored by `weir login`.",
    });
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

async function readJson(file: string): Promise<unknown | undefined> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new CliError(EXIT.auth, `Cannot read ${file}: ${(error as Error).message}`, {
      fix: "Check the file permissions or delete the file and run `weir login`.",
    });
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new CliError(EXIT.auth, `${file} is not valid JSON.`, {
      fix: `Fix or delete ${file}, then run \`weir login\`.`,
    });
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

async function findProjectFile(io: Io): Promise<string | undefined> {
  const p = pathFor(io.platform);
  let dir = io.cwd;
  for (;;) {
    const candidate = p.join(dir, PROJECT_FILE);
    try {
      await readFile(candidate, "utf8");
      return candidate;
    } catch {
      // not here, keep walking up
    }
    const parent = p.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * Resolves settings with precedence: flags > env (WEIR_URL, WEIR_TOKEN) > project file
 * (url and inbox only) > user config file > defaults (none).
 */
export async function loadConfig(
  io: Io,
  ui: Pick<Ui, "warn" | "debug">,
  urlFlag: string | undefined,
): Promise<ResolvedConfig> {
  const user = asRecord(await readJson(userConfigPath(io)));

  let project: Record<string, unknown> = {};
  const projectPath = await findProjectFile(io);
  if (projectPath) {
    project = asRecord(await readJson(projectPath));
    if ("token" in project) {
      ui.warn(
        `Ignoring "token" in ${projectPath}: project files are committed to git. Use \`weir login\` or WEIR_TOKEN instead.`,
      );
    }
    ui.debug(`config: project file ${projectPath}`, 2);
  }

  const result: ResolvedConfig = {
    url: undefined,
    token: undefined,
    inbox: str(project.inbox),
    urlSource: undefined,
    tokenSource: undefined,
    tokenOrigin: undefined,
  };

  const urls: [Source, string | undefined, string][] = [
    ["flag", urlFlag, "--url"],
    ["env", str(io.env.WEIR_URL), "WEIR_URL"],
    ["project", str(project.url), `"url" in ${projectPath}`],
    ["user", str(user.url), `"url" in ${userConfigPath(io)}`],
  ];
  for (const [source, value, label] of urls) {
    if (value !== undefined) {
      result.url = normalizeUrl(value, label, source === "flag" ? EXIT.usage : EXIT.auth);
      result.urlSource = source;
      break;
    }
  }

  const tokens: [Source, string | undefined][] = [
    ["env", str(io.env.WEIR_TOKEN)],
    ["user", str(user.token)],
  ];
  for (const [source, value] of tokens) {
    if (value !== undefined) {
      result.token = value;
      result.tokenSource = source;
      if (source === "user") {
        const stored = str(user.origin) ?? str(user.url);
        try {
          result.tokenOrigin = stored ? originOf(stored) : undefined;
        } catch {
          result.tokenOrigin = undefined;
        }
      }
      break;
    }
  }

  ui.debug(
    `config: url from ${result.urlSource ?? "none"}, token from ${result.tokenSource ?? "none"}`,
    2,
  );
  return result;
}

/** Fails with exit 3 and a fix when the URL or token is missing. */
export function requireAuth(config: ResolvedConfig): { url: string; token: string } {
  if (!config.url) {
    throw new CliError(EXIT.auth, "No server URL is configured.", {
      fix: "Set the URL with `weir login` or WEIR_URL.",
    });
  }
  if (!config.token) {
    throw new CliError(EXIT.auth, "No admin token is configured.", {
      fix: "Run `weir login`, or set WEIR_TOKEN.",
    });
  }
  // A stored token belongs to the server it was issued for. A URL from a flag, WEIR_URL or a
  // (possibly cloned, hostile) .weir.json must not receive it. WEIR_TOKEN is the user's explicit
  // choice and works with any URL.
  if (config.tokenSource === "user" && originOf(config.url) !== config.tokenOrigin) {
    throw new CliError(
      EXIT.auth,
      `The stored token was issued for ${config.tokenOrigin ?? "another server"}, not ${originOf(config.url)} (URL from ${config.urlSource}).`,
      {
        fix: `Run \`weir login --url ${config.url}\` to store a token for this server, or set WEIR_TOKEN explicitly.`,
      },
    );
  }
  return { url: config.url, token: config.token };
}

const LOOPBACK = /^(localhost|\[::1\]|127(\.\d{1,3}){3})$/i;

/** True when http:// cannot leak the token off this machine. */
export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK.test(hostname) || hostname.toLowerCase().endsWith(".localhost");
}

/** Warns once per invocation when the token would cross the network in cleartext. */
export function warnIfCleartext(ui: Pick<Ui, "warn">, url: string): void {
  const u = new URL(url);
  if (u.protocol === "http:" && !isLoopbackHost(u.hostname)) {
    ui.warn(
      `${u.origin} uses http://: the admin token will travel unencrypted. Use https:// if the server supports it.`,
    );
  }
}

/**
 * Writes the user config file atomically. On POSIX the file is created with mode 0600 and the
 * directory 0700. On Windows there are no POSIX modes: the file inherits the ACL of the per-user
 * profile folder (%APPDATA%), which is private to the user, and nothing more is attempted.
 */
export async function saveUserConfig(
  io: Pick<Io, "env" | "platform" | "homedir">,
  values: { url: string; token: string },
): Promise<string> {
  const file = userConfigPath(io);
  const p = pathFor(io.platform);
  const dir = p.dirname(file);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // mkdir leaves an existing directory as it was, so tighten a loose one too.
  if (io.platform !== "win32") await chmod(dir, 0o700);
  const tmp = p.join(dir, `.config.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeFile(
      tmp,
      `${JSON.stringify({ url: values.url, origin: originOf(values.url), token: values.token }, null, 2)}\n`,
      { mode: 0o600 },
    );
    await rename(tmp, file);
  } catch (error) {
    await rm(tmp, { force: true });
    throw new CliError(EXIT.unexpected, `Cannot write ${file}: ${(error as Error).message}`, {
      fix: "Check that the directory is writable.",
    });
  }
  if (io.platform !== "win32") await chmod(file, 0o600);
  return file;
}
