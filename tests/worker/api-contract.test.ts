import { reset } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_TOKEN } from "../../src/shared/constants";
import { type ApiError, ERROR_STATUS, type HealthResponse } from "../../src/shared/contract";
import worker from "../../src/worker/index";
import type { Env } from "../../src/worker/types";
import { api, authHeaders, createInbox, ingestId, ORIGIN, testEnv } from "./helpers";

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

async function expectError(res: Response, code: keyof typeof ERROR_STATUS): Promise<ApiError> {
  expect(res.status).toBe(ERROR_STATUS[code]);
  const body = (await res.json()) as ApiError;
  expect(body.code).toBe(code);
  expect(typeof body.message).toBe("string");
  return body;
}

describe("error contract", () => {
  it("answers unknown API paths and wrong methods with JSON not_found", async () => {
    await expectError(await api("/api/nope"), "not_found");
    await expectError(await api("/api/inboxes", { method: "DELETE" }), "not_found");
    await expectError(await api("/api/auth/verify", { method: "POST" }), "not_found");
  });

  it("answers 401 unauthorized with the ApiError shape", async () => {
    const res = await api("/api/inboxes", { headers: { authorization: "Bearer wrong" } });
    await expectError(res, "unauthorized");
  });

  it("answers malformed percent-encoding in any path with 404 not_found", async () => {
    const id = await createInbox();
    const paths = [
      `/api/inboxes/%zz`,
      `/api/inboxes/%E0%A4%A`,
      `/api/inboxes/${id}/events/%`,
      `/api/inboxes/${id}/events/%zz/replay`,
      `/i/%zz`,
      `/i/${id}/%E0%A4%A`,
      `/ws/%zz`,
    ];
    for (const path of paths) {
      const res = await api(path, { headers: { upgrade: "websocket" } });
      await expectError(res, "not_found");
    }
  });

  it("returns 503 setup_required with a reason on every route family", async () => {
    const cases: Array<[string | undefined, string]> = [
      [undefined, "missing"],
      ["", "missing"],
      ["short-token-123", "too_short"],
      [ADMIN_TOKEN.placeholder, "placeholder"],
    ];
    for (const [token, reason] of cases) {
      const badEnv: Env = { ...testEnv, ADMIN_TOKEN: token };
      for (const path of ["/api/auth/verify", "/api/inboxes", "/i/x.y", "/ws/x.y"]) {
        const res = await worker.fetch(new Request(`${ORIGIN}${path}`), badEnv);
        const body = (await expectError(res, "setup_required")) as ApiError & { reason: string };
        expect(body.reason).toBe(reason);
      }
    }
  });

  it("serves /healthz publicly and always with 200", async () => {
    const ok = (await (
      await api("/healthz", { headers: { authorization: "" } })
    ).json()) as HealthResponse;
    expect(ok).toEqual({ ok: true, status: "up", setup: "ready" });
    const res = await worker.fetch(new Request(`${ORIGIN}/healthz`), {
      ...testEnv,
      ADMIN_TOKEN: "short",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      status: "up",
      setup: "setup_required",
      reason: "too_short",
    });
  });

  it("never echoes raw internal error text", async () => {
    const brokenEnv = {
      ...testEnv,
      INBOX_DO: {
        getByName: () => {
          throw new Error("secret-internal-detail");
        },
      },
    } as unknown as Env;
    const id = await createInbox();
    const res = await worker.fetch(
      new Request(`${ORIGIN}/api/inboxes/${id}`, { headers: authHeaders() }),
      brokenEnv,
    );
    await expectError(res.clone(), "internal_error");
    expect(await res.text()).not.toContain("secret-internal-detail");
  });

  it("returns 400 invalid_request for malformed JSON bodies", async () => {
    const id = await createInbox();
    const bad = { method: "PATCH", body: "{nope", headers: { "content-type": "application/json" } };
    await expectError(await api(`/api/inboxes/${id}`, bad), "invalid_request");
    await expectError(await api(`/api/inboxes/${id}/response`, bad), "invalid_request");
    await expectError(await api("/api/inboxes", { ...bad, method: "POST" }), "invalid_request");
  });

  it("returns 200 with an error record when the replay target fails", async () => {
    const id = await createInbox();
    const eventId = await ingestId(id, { body: "x" });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("connect refused"));
    const res = await api(`/api/inboxes/${id}/events/${eventId}/replay`, {
      method: "POST",
      json: { targetUrl: "https://receiver.example.org/hook" },
    });
    expect(res.status).toBe(200);
    const { replay } = (await res.json()) as { replay: { status: number | null; error: string } };
    expect(replay.status).toBeNull();
    expect(replay.error).toBeTruthy();
  });
});
