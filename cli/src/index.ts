// Library entry used by the tests; the shipped binary is main.ts.
import "./commands/index.ts";

export {
  ApiClient,
  errorFromResponse,
  exitForStatus,
  formatLocalTime,
  readJsonCapped,
} from "./api.ts";
export { COMMANDS, parseArgs, tokenFlagError } from "./args.ts";
export { run } from "./cli.ts";
export { expectArray } from "./commands/common.ts";
export { forwardHeaders, parseTarget, targetUrl } from "./commands/forward.ts";
export {
  isLoopbackHost,
  loadConfig,
  normalizeUrl,
  originOf,
  requireAuth,
  saveUserConfig,
  userConfigPath,
  warnIfCleartext,
} from "./config.ts";
export { CliError, EXIT } from "./errors.ts";
export type { Io } from "./io.ts";
export {
  colorEnabled,
  DEFAULT_COLUMNS,
  renderTable,
  sanitize,
  truncate,
  Ui,
} from "./output.ts";
export { VERSION } from "./version.ts";
