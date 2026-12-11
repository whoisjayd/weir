import { describe, expect, it } from "vitest";
import {
  filterEvents,
  isFiltering,
  mergeEvents,
  neighbourId,
  reconcileNewestPage,
} from "../../src/client/lib/events";
import type { WebhookEventSummary } from "../../src/shared/contract";

function ev(id: string, method = "POST", path = "/a", query = ""): WebhookEventSummary {
  return {
    id,
    arrivedAt: 0,
    method,
    path,
    query,
    contentType: null,
    originalSize: 1,
    truncated: false,
  };
}

describe("mergeEvents", () => {
  it("dedupes by id and keeps newest first", () => {
    const merged = mergeEvents([ev("03"), ev("01")], [ev("02"), ev("03")]);
    expect(merged.map((e) => e.id)).toEqual(["03", "02", "01"]);
  });

  it("lets incoming data win for the same id", () => {
    const merged = mergeEvents([ev("01", "GET")], [ev("01", "PUT")]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.method).toBe("PUT");
  });
});

describe("reconcileNewestPage", () => {
  const held = { events: [ev("05"), ev("04")], cursor: "04" };

  it("merges when the page overlaps held events and keeps the older cursor", () => {
    const next = reconcileNewestPage(held, {
      events: [ev("07"), ev("06"), ev("05")],
      nextCursor: "05",
    });
    expect(next.events.map((e) => e.id)).toEqual(["07", "06", "05", "04"]);
    expect(next.cursor).toBe("04");
  });

  it("drops held events when a gap is possible", () => {
    const next = reconcileNewestPage(held, { events: [ev("99"), ev("98")], nextCursor: "98" });
    expect(next.events.map((e) => e.id)).toEqual(["99", "98"]);
    expect(next.cursor).toBe("98");
  });

  it("adopts the page when nothing is held", () => {
    const next = reconcileNewestPage(
      { events: [], cursor: null },
      { events: [ev("02")], nextCursor: null },
    );
    expect(next.events).toHaveLength(1);
  });
});

describe("filterEvents", () => {
  const list = [
    ev("3", "POST", "/stripe"),
    ev("2", "GET", "/health", "?full=1"),
    ev("1", "DELETE", "/x"),
  ];

  it("filters by method, text and both", () => {
    expect(filterEvents(list, { method: "GET", text: "" })).toHaveLength(1);
    expect(filterEvents(list, { method: "", text: "STRIPE" })).toHaveLength(1);
    expect(filterEvents(list, { method: "", text: "full=1" })).toHaveLength(1);
    expect(filterEvents(list, { method: "POST", text: "health" })).toHaveLength(0);
  });

  it("detects an active filter", () => {
    expect(isFiltering({ method: "", text: "  " })).toBe(false);
    expect(isFiltering({ method: "GET", text: "" })).toBe(true);
  });
});

describe("neighbourId", () => {
  const list = [ev("3"), ev("2"), ev("1")];
  it("moves and clamps", () => {
    expect(neighbourId(list, "3", 1)).toBe("2");
    expect(neighbourId(list, "1", 1)).toBe("1");
    expect(neighbourId(list, "3", -1)).toBe("3");
    expect(neighbourId(list, undefined, 1)).toBe("3");
    expect(neighbourId([], "3", 1)).toBeUndefined();
  });
});

describe("bare query strings from the worker", () => {
  it("matches the text filter on a query stored without the question mark", () => {
    const list = [ev("a", "POST", "/x", "order=42"), ev("b", "POST", "/x", "")];
    expect(filterEvents(list, { method: "", text: "x?order" }).map((e) => e.id)).toEqual(["a"]);
  });
});
