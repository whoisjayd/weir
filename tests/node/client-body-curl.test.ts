import { describe, expect, it } from "vitest";
import { bodyFilename, decodeBody } from "../../src/client/lib/body";
import { buildCurl, shellQuote } from "../../src/client/lib/curl";
import type { WebhookEvent } from "../../src/shared/contract";

function event(overrides: Partial<WebhookEvent>): WebhookEvent {
  return {
    id: "01J0EVENT",
    arrivedAt: 1,
    method: "POST",
    path: "/stripe",
    query: "",
    contentType: "application/json",
    originalSize: 0,
    truncated: false,
    headers: {},
    body: "",
    bodyEncoding: "text",
    ...overrides,
  };
}

describe("decodeBody", () => {
  it("labels an empty body", () => {
    expect(decodeBody(event({ body: "" })).kind).toBe("empty");
  });

  it("parses JSON objects and keeps the exact text bytes", () => {
    const decoded = decodeBody(event({ body: '{"a":1}' }));
    expect(decoded.kind).toBe("json");
    if (decoded.kind === "json") expect(decoded.bytes.length).toBe(7);
  });

  it("falls back to text for invalid JSON and for scalar JSON", () => {
    expect(decodeBody(event({ body: "{oops" })).kind).toBe("text");
    expect(decodeBody(event({ body: "42" })).kind).toBe("text");
  });

  it("decodes base64 to the exact bytes", () => {
    const decoded = decodeBody(event({ body: "AAH/gA==", bodyEncoding: "base64" }));
    expect(decoded.kind).toBe("binary");
    if (decoded.kind === "binary") expect([...decoded.bytes]).toEqual([0, 1, 255, 128]);
  });

  it("counts multi-byte text by bytes", () => {
    const decoded = decodeBody(event({ body: "héllo", contentType: "text/plain" }));
    if (decoded.kind === "text") expect(decoded.bytes.length).toBe(6);
  });

  it("picks a file extension", () => {
    const json = decodeBody(event({ body: "[1]" }));
    expect(bodyFilename("e1", json, "application/json")).toBe("weir-e1.json");
    const bin = decodeBody(event({ body: "AA==", bodyEncoding: "base64" }));
    expect(bodyFilename("e1", bin, null)).toBe("weir-e1.bin");
  });
});

describe("buildCurl", () => {
  it("rebuilds method, url, headers and body", () => {
    const { command, bodyOmitted } = buildCurl(
      event({
        path: "/stripe",
        query: "?a=1&b=two",
        headers: { "content-type": "application/json", host: "x", "content-length": "7" },
        body: '{"a":1}',
      }),
      "https://weir.example.dev",
      "inbox.sig",
    );
    expect(command).toContain(
      "curl -X POST 'https://weir.example.dev/i/inbox.sig/stripe?a=1&b=two'",
    );
    expect(command).toContain("-H 'content-type: application/json'");
    expect(command).toContain("--data-raw '{\"a\":1}'");
    expect(command).not.toContain("content-length");
    expect(command).not.toContain("host:");
    expect(bodyOmitted).toBe(false);
  });

  it("escapes single quotes", () => {
    expect(shellQuote("it's")).toBe("'it'\\''s'");
  });

  it("omits binary bodies and reports it", () => {
    const result = buildCurl(event({ body: "AAEC", bodyEncoding: "base64" }), "https://w.dev", "i");
    expect(result.bodyOmitted).toBe(true);
    expect(result.command).not.toContain("--data-raw");
  });

  it("handles root path, missing query mark and HEAD", () => {
    const root = buildCurl(event({ path: "/", query: "x=1", method: "GET" }), "https://w.dev", "i");
    expect(root.command).toContain("'https://w.dev/i/i?x=1'");
    const head = buildCurl(event({ method: "HEAD" }), "https://w.dev", "i");
    expect(head.command.startsWith("curl --head")).toBe(true);
  });
});

describe("hostile json bodies", () => {
  it("falls back to raw text when nesting is too deep for the tree", () => {
    const body = `${"[".repeat(60000)}${"]".repeat(60000)}`;
    const decoded = decodeBody({ body, bodyEncoding: "text", contentType: "application/json" });
    expect(decoded.kind).toBe("text");
  });

  it("falls back to raw text when there are too many nodes", () => {
    const body = JSON.stringify(Array.from({ length: 6000 }, (_, i) => i));
    expect(decodeBody({ body, bodyEncoding: "text", contentType: "application/json" }).kind).toBe(
      "text",
    );
  });

  it("still shows ordinary json as a tree", () => {
    const body = JSON.stringify({ a: [1, 2, { b: null }] });
    expect(decodeBody({ body, bodyEncoding: "text", contentType: "application/json" }).kind).toBe(
      "json",
    );
  });
});
