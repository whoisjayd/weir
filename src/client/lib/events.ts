import type { WebhookEventSummary } from "../../shared/contract";
import { normalizeQuery } from "./query";

/** Ids sort lexicographically; newest is greatest. */
export function byNewest(a: WebhookEventSummary, b: WebhookEventSummary): number {
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/** Merges two lists, dropping duplicate ids (incoming wins) and keeping newest first. */
export function mergeEvents(
  held: readonly WebhookEventSummary[],
  incoming: readonly WebhookEventSummary[],
): WebhookEventSummary[] {
  const byId = new Map<string, WebhookEventSummary>();
  for (const event of held) byId.set(event.id, event);
  for (const event of incoming) byId.set(event.id, event);
  return [...byId.values()].sort(byNewest);
}

export interface FeedState {
  events: WebhookEventSummary[];
  cursor: string | null;
}

/**
 * Applies a freshly fetched newest page after a reconnect. If the page may not overlap what is
 * held (the oldest fetched event is newer than the newest held one and more pages exist), events
 * were missed; the older list is dropped so no silent gap remains.
 */
export function reconcileNewestPage(
  held: FeedState,
  page: { events: WebhookEventSummary[]; nextCursor: string | null },
): FeedState {
  const newestHeld = held.events[0]?.id;
  const oldestFetched = page.events[page.events.length - 1]?.id;
  const gap =
    newestHeld !== undefined &&
    oldestFetched !== undefined &&
    page.nextCursor !== null &&
    oldestFetched > newestHeld;
  if (held.events.length === 0 || gap) {
    return { events: mergeEvents([], page.events), cursor: page.nextCursor };
  }
  return { events: mergeEvents(held.events, page.events), cursor: held.cursor };
}

export interface EventFilter {
  method: string;
  text: string;
}

export const NO_FILTER: EventFilter = { method: "", text: "" };

export function isFiltering(filter: EventFilter): boolean {
  return filter.method !== "" || filter.text.trim() !== "";
}

export function filterEvents(events: readonly WebhookEventSummary[], filter: EventFilter) {
  const needle = filter.text.trim().toLowerCase();
  return events.filter((event) => {
    if (filter.method && event.method !== filter.method) return false;
    if (!needle) return true;
    const haystack = `${event.method} ${event.path}${normalizeQuery(event.query)} ${event.contentType ?? ""}`;
    return haystack.toLowerCase().includes(needle);
  });
}

export function methodsIn(events: readonly WebhookEventSummary[]): string[] {
  return [...new Set(events.map((event) => event.method))].sort();
}

export function eventLabel(event: Pick<WebhookEventSummary, "method" | "path">): string {
  return `${event.method} ${event.path}`;
}

/** Index of the neighbour of `id` in `events`, clamped; -1 when `id` is not found. */
export function neighbourId(
  events: readonly WebhookEventSummary[],
  id: string | undefined,
  step: 1 | -1,
): string | undefined {
  if (events.length === 0) return undefined;
  const index = events.findIndex((event) => event.id === id);
  if (index === -1) return events[0]?.id;
  return events[Math.min(events.length - 1, Math.max(0, index + step))]?.id;
}
