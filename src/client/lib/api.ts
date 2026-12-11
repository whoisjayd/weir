import { LIMITS, ROUTES } from "../../shared/constants";
import type {
  EventsPage,
  HealthResponse,
  InboxDetail,
  InboxResponseConfig,
  InboxSummary,
  QuotaLimits,
  ReplayRecord,
  WebhookEvent,
} from "../../shared/contract";
import { type ApiRequestError, networkError, toApiError } from "./errors";

export interface ApiHooks {
  onUnauthorized(): void;
  onQuota(resetAt: number | null): void;
  onSuccess(): void;
}

export interface EventDetail {
  event: WebhookEvent;
  replays: ReplayRecord[];
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/** GET /healthz is public; it decides between the setup screen and sign-in. */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  let response: Response;
  try {
    response = await fetch(ROUTES.health, { signal });
  } catch {
    throw networkError();
  }
  const body = await readJson(response);
  if (!response.ok && response.status !== 503) throw toApiError(response.status, body, null);
  const health = body as Partial<HealthResponse>;
  if (health.setup !== "ready" && health.setup !== "setup_required") {
    throw toApiError(response.status, body, null);
  }
  return health as HealthResponse;
}

export function createApi(token: string, hooks: ApiHooks) {
  async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal) {
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    let response: Response;
    try {
      response = await fetch(`${ROUTES.apiPrefix}${path}`, {
        method,
        headers,
        signal,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw networkError();
    }
    const payload = await readJson(response);
    if (!response.ok)
      throw report(toApiError(response.status, payload, response.headers.get("retry-after")));
    hooks.onSuccess();
    return payload as T;
  }

  function report(error: ApiRequestError): ApiRequestError {
    if (error.code === "unauthorized") hooks.onUnauthorized();
    if (error.code === "quota") hooks.onQuota(error.resetAt ?? null);
    return error;
  }

  const inbox = (id: string) => `/inboxes/${encodeURIComponent(id)}`;

  return {
    verify: (signal?: AbortSignal) =>
      request<{ ok: true; limits: QuotaLimits }>("GET", "/auth/verify", undefined, signal),
    listInboxes: (signal?: AbortSignal) =>
      request<{ inboxes: InboxSummary[]; limits: QuotaLimits }>(
        "GET",
        "/inboxes",
        undefined,
        signal,
      ),
    createInbox: (name: string) => request<{ inbox: InboxSummary }>("POST", "/inboxes", { name }),
    getInbox: (id: string, signal?: AbortSignal) =>
      request<{ inbox: InboxDetail }>("GET", inbox(id), undefined, signal),
    renameInbox: (id: string, name: string) =>
      request<{ inbox: InboxDetail }>("PATCH", inbox(id), { name }),
    deleteInbox: (id: string) => request<unknown>("DELETE", inbox(id)),
    setResponse: (id: string, response: InboxResponseConfig) =>
      request<{ response: InboxResponseConfig }>("PATCH", `${inbox(id)}/response`, response),
    listEvents: (id: string, before: string | null, signal?: AbortSignal) => {
      const query = new URLSearchParams({ limit: String(LIMITS.pageSizeDefault) });
      if (before) query.set("before", before);
      return request<EventsPage>("GET", `${inbox(id)}/events?${query}`, undefined, signal);
    },
    getEvent: (id: string, eventId: string, signal?: AbortSignal) =>
      request<EventDetail>(
        "GET",
        `${inbox(id)}/events/${encodeURIComponent(eventId)}`,
        undefined,
        signal,
      ),
    clearEvents: (id: string) => request<unknown>("DELETE", `${inbox(id)}/events`),
    replay: (id: string, eventId: string, targetUrl: string) =>
      request<{ replay: ReplayRecord }>(
        "POST",
        `${inbox(id)}/events/${encodeURIComponent(eventId)}/replay`,
        { targetUrl },
      ),
  };
}

export type Api = ReturnType<typeof createApi>;
