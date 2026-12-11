import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatCountdown,
  formatDuration,
  pluralize,
  relativeTime,
} from "../../src/client/lib/format";

describe("client format", () => {
  it("formats relative time with seconds, minutes, hours and days", () => {
    const now = 1_000_000_000_000;
    expect(relativeTime(now - 1000, now)).toBe("just now");
    expect(relativeTime(now - 12_000, now)).toBe("12s ago");
    expect(relativeTime(now - 5 * 60_000, now)).toBe("5m ago");
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe("3h ago");
    expect(relativeTime(now - 2 * 86_400_000, now)).toBe("2d ago");
    expect(relativeTime(now + 60_000, now)).toBe("just now");
  });

  it("formats bytes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(256 * 1024)).toBe("256 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3 MB");
  });

  it("formats durations and countdowns", () => {
    expect(formatDuration(42)).toBe("42 ms");
    expect(formatDuration(1500)).toBe("1.50 s");
    expect(formatCountdown(30_000)).toBe("1 min");
    expect(formatCountdown(3 * 3_600_000)).toBe("3 h");
    expect(formatCountdown(3 * 3_600_000 + 12 * 60_000)).toBe("3 h 12 min");
  });

  it("pluralizes", () => {
    expect(pluralize(1, "event")).toBe("1 event");
    expect(pluralize(2, "event")).toBe("2 events");
  });
});
