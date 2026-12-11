import type { WebhookEventSummary } from "../../src/shared/contract.ts";
import { sanitize } from "./output.ts";

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** Local time as YYYY-MM-DD HH:MM:SS for humans. */
export function localTime(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function isoTime(epochMs: number | null): string {
  return epochMs === null ? "" : new Date(epochMs).toISOString();
}

export function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function eventTarget(event: Pick<WebhookEventSummary, "path" | "query">): string {
  const query = event.query.replace(/^\?/, "");
  return query ? `${event.path}?${query}` : event.path;
}

/** Tab-separated, one event per line. Cells are sanitised so a hostile path cannot add columns. */
export function plainEvent(event: WebhookEventSummary): string {
  return [
    event.id,
    isoTime(event.arrivedAt),
    event.method,
    eventTarget(event),
    event.contentType ?? "",
    String(event.originalSize),
    event.truncated ? "truncated" : "",
  ]
    .map(sanitize)
    .join("\t");
}
