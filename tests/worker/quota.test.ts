import { afterEach, describe, expect, it, vi } from "vitest";
import { DAY_MS } from "../../src/shared/constants";
import type { ApiError } from "../../src/shared/contract";
import worker from "../../src/worker/index";
import type { Env } from "../../src/worker/types";
import { authHeaders, ORIGIN, testEnv } from "./helpers";

const SIGNED_ID = "AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA";

afterEach(() => {
  vi.useRealTimers();
});

/** An env whose Durable Object namespaces fail the way the Free plan does when out of quota. */
function failingEnv(error: unknown, mode: "throws" | "rejects"): Env {
  const fail = () => Promise.reject(error);
  const registry = new Proxy({}, { get: () => fail });
  return {
    ...testEnv,
    REGISTRY_DO: { getByName: () => registry },
    INBOX_DO: {
      getByName: () => {
        if (mode === "throws") throw error;
        return new Proxy({}, { get: () => fail });
      },
    },
  } as unknown as Env;
}

const QUOTA_MESSAGES = [
  "Exceeded allowed rows written in Durable Objects free tier.",
  "Exceeded allowed rows read in Durable Objects free tier.",
  "Exceeded allowed duration in Durable Objects free tier.",
  "Exceeded allowed requests in Durable Objects free tier.",
  "Worker exceeded free tier limits",
  "SQLITE_FULL: database or disk is full",
  "database or disk is full",
];

const NOT_QUOTA_MESSAGES = [
  "Network connection lost.",
  "storage operation failed unexpectedly",
  "rate limit parser: unexpected token",
  "quota",
  "Exceeded allowed size of the thing", // no "free tier": not our classification
  "429",
];

async function call(env: Env, path: string): Promise<Response> {
  return worker.fetch(new Request(`${ORIGIN}${path}`, { headers: authHeaders() }), env);
}

describe("quota classification", () => {
  for (const mode of ["throws", "rejects"] as const) {
    it(`maps free plan quota errors to 503 quota (${mode})`, async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.UTC(2026, 5, 10, 22, 30, 0));
      const resetAt = Date.UTC(2026, 5, 11, 0, 0, 0);
      for (const message of QUOTA_MESSAGES) {
        for (const path of [`/api/inboxes/${SIGNED_ID}`, "/api/inboxes"]) {
          const env = failingEnv(new Error(message), mode);
          // Forged ids stop at 404, so use a real id for the inbox path.
          const res = await call(env, path.replace(SIGNED_ID, await realId()));
          expect(res.status, message).toBe(503);
          expect(res.headers.get("retry-after")).toBe(String(90 * 60));
          const body = (await res.json()) as ApiError;
          expect(body).toMatchObject({ code: "quota", retryAfter: 90 * 60, resetAt });
          expect(JSON.stringify(body)).not.toContain(message);
        }
      }
    });

    it(`maps everything else to a generic 500 internal_error (${mode})`, async () => {
      for (const message of NOT_QUOTA_MESSAGES) {
        const res = await call(failingEnv(new Error(message), mode), "/api/inboxes");
        expect(res.status, message).toBe(500);
        const text = await res.text();
        expect(JSON.parse(text).code).toBe("internal_error");
        expect(text).not.toContain(message);
      }
    });
  }

  it("finds quota text in the cause chain and wraps non-Error throws", async () => {
    const nested = new Error("wrapper", { cause: new Error(QUOTA_MESSAGES[0]) });
    expect((await call(failingEnv(nested, "rejects"), "/api/inboxes")).status).toBe(503);
    expect((await call(failingEnv(QUOTA_MESSAGES[0], "rejects"), "/api/inboxes")).status).toBe(503);
  });

  it("resets at the next 00:00 UTC and never reports a zero wait", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 0, 1, 0, 0, 0));
    const res = await call(failingEnv(new Error(QUOTA_MESSAGES[0]), "rejects"), "/api/inboxes");
    const body = (await res.json()) as ApiError;
    expect(body.resetAt).toBe(Date.UTC(2026, 0, 1, 0, 0, 0) + DAY_MS);
    expect(body.retryAfter).toBe(DAY_MS / 1000);
  });
});

async function realId(): Promise<string> {
  const { createSignedInboxId } = await import("../../src/worker/auth/inbox-id");
  const { TOKEN } = await import("./helpers");
  return createSignedInboxId(TOKEN);
}
