import { ROUTES } from "../shared/constants";
import type { HealthResponse, SetupRequiredError } from "../shared/contract";
import { handleIngest, handleLive } from "./api/data-plane";
import { handleApi } from "./api/routes";
import { checkSetupStatus } from "./auth/token";
import { errorResponse, errorToResponse, jsonResponse, log } from "./errors";
import { InboxDurableObject } from "./inbox/inbox-do";
import { RegistryDurableObject } from "./registry/registry-do";
import type { Env } from "./types";

export { InboxDurableObject, RegistryDurableObject };

const SETUP_MESSAGES: Record<SetupRequiredError["reason"], string> = {
  missing: "ADMIN_TOKEN is not configured.",
  too_short: "ADMIN_TOKEN must be at least 24 characters long.",
  placeholder: "ADMIN_TOKEN is still set to the example placeholder value.",
};

interface Failure {
  code: string;
  error?: string;
}

const SAFE_ID_PREFIX = /^[A-Za-z0-9_-]{1,8}/;

function startsWithRoute(path: string, prefix: string): boolean {
  return path.startsWith(`${prefix}/`);
}

/** Just enough of the id to correlate log lines; ids in paths may be forged, so only a safe prefix. */
function inboxPrefix(path: string): string | undefined {
  const [, family, second, third] = path.split("/");
  const candidate = family === "api" ? (second === "inboxes" ? third : undefined) : second;
  return candidate?.match(SAFE_ID_PREFIX)?.[0];
}

function logOutcome(route: string, path: string, status: number, failure?: Failure): void {
  const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
  log(level, { route, status, inbox: inboxPrefix(path), ...failure });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const setup = checkSetupStatus(env);

    if (path === ROUTES.health) {
      const body: HealthResponse = {
        ok: true,
        status: "up",
        setup: setup.ok ? "ready" : "setup_required",
        ...(setup.ok ? {} : { reason: setup.reason }),
      };
      return jsonResponse(body);
    }

    const isApi = startsWithRoute(path, ROUTES.apiPrefix);
    const isIngest = startsWithRoute(path, ROUTES.ingestPrefix);
    const isLive = startsWithRoute(path, ROUTES.wsPrefix);
    if (!isApi && !isIngest && !isLive) {
      return env.ASSETS ? env.ASSETS.fetch(request) : errorResponse("not_found", "Not found.");
    }
    const route = isIngest ? "ingest" : isLive ? "live" : "api";

    if (!setup.ok) {
      logOutcome(route, path, 503);
      return errorResponse(
        "setup_required",
        `${SETUP_MESSAGES[setup.reason]} Configure ADMIN_TOKEN in your Worker secrets (or .dev.vars locally) and redeploy/restart.`,
        { reason: setup.reason },
      );
    }

    try {
      const handler = isIngest ? handleIngest : isLive ? handleLive : handleApi;
      const response = await handler(request, url, env, setup.token);
      logOutcome(route, path, response.status);
      return response;
    } catch (err) {
      const { response, code } = errorToResponse(err);
      // Only the class of an unexpected error is logged: its message may contain request data.
      const error = code === "internal_error" && err instanceof Error ? err.name : undefined;
      logOutcome(route, path, response.status, { code, error });
      return response;
    }
  },
};
