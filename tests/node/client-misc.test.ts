import { describe, expect, it } from "vitest";
import { reconnectDelay } from "../../src/client/lib/backoff";
import { toApiError } from "../../src/client/lib/errors";
import { isMaskedHeader, sortedHeaders } from "../../src/client/lib/headers";
import { parseQuery } from "../../src/client/lib/query";
import { checkReplayTarget } from "../../src/client/lib/replayTarget";
import { validateResponse } from "../../src/client/lib/responseForm";
import { parseRoute, routePath } from "../../src/client/lib/route";
import { LIVE } from "../../src/shared/constants";

describe("reconnectDelay", () => {
  it("grows exponentially and stays within the contract bounds", () => {
    const { minMs, maxMs } = LIVE.reconnect;
    expect(reconnectDelay(0, () => 0)).toBe(minMs);
    expect(reconnectDelay(1, () => 0)).toBe(2 * minMs);
    expect(reconnectDelay(3, () => 0)).toBe(8 * minMs);
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const delay = reconnectDelay(attempt);
      expect(delay).toBeGreaterThanOrEqual(minMs);
      expect(delay).toBeLessThanOrEqual(maxMs);
    }
    expect(reconnectDelay(30, () => 1)).toBe(maxMs);
  });
});

describe("headers", () => {
  it("masks the contract list case-insensitively", () => {
    expect(isMaskedHeader("Authorization")).toBe(true);
    expect(isMaskedHeader("stripe-signature")).toBe(true);
    expect(isMaskedHeader("content-type")).toBe(false);
  });

  it("sorts headers by name", () => {
    expect(sortedHeaders({ b: "2", a: "1" }).map(([name]) => name)).toEqual(["a", "b"]);
  });
});

describe("parseQuery", () => {
  it("keeps duplicates, decodes values, and tolerates the leading mark", () => {
    expect(parseQuery("?a=1&a=2&b=x%20y&c")).toEqual([
      { key: "a", value: "1" },
      { key: "a", value: "2" },
      { key: "b", value: "x y" },
      { key: "c", value: "" },
    ]);
    expect(parseQuery("")).toEqual([]);
    expect(parseQuery("?")).toEqual([]);
  });
});

describe("routes", () => {
  it("round-trips inbox and event routes", () => {
    expect(parseRoute("")).toEqual({ name: "inboxes" });
    expect(parseRoute("#/inbox/abc.def")).toEqual({ name: "inbox", inboxId: "abc.def" });
    const route = { name: "inbox", inboxId: "a.b", eventId: "01J" } as const;
    expect(parseRoute(routePath(route))).toEqual(route);
    expect(parseRoute("#/nonsense/1")).toEqual({ name: "inboxes" });
    expect(parseRoute("#/inbox/%E0%A4%A")).toEqual({ name: "inbox", inboxId: "%E0%A4%A" });
  });
});

describe("validateResponse", () => {
  const ok = { status: "200", contentType: "application/json", body: "{}", useDefault: false };

  it("accepts a valid draft", () => {
    expect(validateResponse(ok)).toEqual({});
  });

  it("rejects out-of-range and non-integer statuses", () => {
    for (const status of ["199", "600", "abc", "", "200.5"]) {
      expect(validateResponse({ ...ok, status }).status).toBeTruthy();
    }
    expect(validateResponse({ ...ok, status: "599" }).status).toBeUndefined();
  });

  it("counts body size in bytes and skips it for the default response", () => {
    const body = "é".repeat(2049);
    expect(validateResponse({ ...ok, body }).body).toContain("4098");
    expect(validateResponse({ ...ok, body: "x".repeat(4096) }).body).toBeUndefined();
    expect(validateResponse({ ...ok, body, useDefault: true }).body).toBeUndefined();
  });

  it("validates the content type", () => {
    expect(
      validateResponse({ ...ok, contentType: "text/plain; charset=utf-8" }).contentType,
    ).toBeUndefined();
    expect(validateResponse({ ...ok, contentType: "nonsense" }).contentType).toBeTruthy();
  });
});

describe("toApiError", () => {
  it("maps known codes and extra fields", () => {
    const error = toApiError(
      503,
      { code: "quota", message: "Daily limit", resetAt: 1700000000000 },
      null,
    );
    expect(error.code).toBe("quota");
    expect(error.resetAt).toBe(1700000000000);
  });

  it("uses the Retry-After header as a fallback and tolerates garbage", () => {
    expect(toApiError(429, { code: "rate_limited", message: "x" }, "7").retryAfter).toBe(7);
    const odd = toApiError(502, "<html>", null);
    expect(odd.code).toBe("internal_error");
    expect(odd.message).toContain("502");
  });
});

describe("checkReplayTarget", () => {
  it("accepts public http and https URLs", () => {
    expect(checkReplayTarget("https://api.example.com/hooks").ok).toBe(true);
    expect(checkReplayTarget("  http://203.0.113.9:8080/x ").ok).toBe(true);
    expect(checkReplayTarget("http://172.32.0.1/").ok).toBe(true);
  });

  it("flags localhost and private networks as unreachable", () => {
    for (const target of [
      "http://localhost:3000",
      "http://127.0.0.1/",
      "http://192.168.1.20/",
      "http://10.0.0.5/",
      "http://172.20.1.1/",
      "http://[::1]:3000/",
      "http://printer.local/",
    ]) {
      const result = checkReplayTarget(target);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.unreachable).toBe(true);
    }
  });

  it("rejects empty, malformed and non-http input", () => {
    for (const target of ["", "example.com", "ftp://example.com/"]) {
      expect(checkReplayTarget(target).ok).toBe(false);
    }
  });
});
