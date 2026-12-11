import { useCallback, useEffect, useRef, useState } from "react";
import type { WebhookEventSummary } from "../../../shared/contract";
import type { Api } from "../../lib/api";
import { describeError } from "../../lib/errors";
import { mergeEvents, reconcileNewestPage } from "../../lib/events";

export type EventsPhase = "loading" | "ready" | "error";
const FRESH_MS = 2400;

/** Event summaries for one inbox: first page, older pages, newest-page refetch and live inserts. */
export function useEvents(api: Api, inboxId: string) {
  const [events, setEvents] = useState<WebhookEventSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [phase, setPhase] = useState<EventsPhase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const held = useRef(events);
  held.current = events;

  const load = useCallback(
    (signal?: AbortSignal) => {
      setPhase("loading");
      setError(null);
      api
        .listEvents(inboxId, null, signal)
        .then((page) => {
          setEvents((list) => mergeEvents(list, page.events));
          setCursor(page.nextCursor);
          setPhase("ready");
        })
        .catch((e: unknown) => {
          if (signal?.aborted) return;
          setError(describeError(e));
          setPhase("error");
        });
    },
    [api, inboxId],
  );

  useEffect(() => {
    setEvents([]);
    setCursor(null);
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const refetchNewest = useCallback(() => {
    api
      .listEvents(inboxId, null)
      .then((page) => {
        const next = reconcileNewestPage({ events: held.current, cursor }, page);
        setEvents(next.events);
        setCursor(next.cursor);
        setPhase("ready");
      })
      .catch(() => undefined);
  }, [api, inboxId, cursor]);

  const loadOlder = useCallback(() => {
    if (!cursor || moreBusy) return;
    setMoreBusy(true);
    setMoreError(null);
    api
      .listEvents(inboxId, cursor)
      .then((page) => {
        setEvents((list) => mergeEvents(list, page.events));
        setCursor(page.nextCursor);
      })
      .catch((e: unknown) => setMoreError(describeError(e)))
      .finally(() => setMoreBusy(false));
  }, [api, inboxId, cursor, moreBusy]);

  /** Inserts a live event. Returns false when it was already held (duplicate). */
  const addLive = useCallback((event: WebhookEventSummary): boolean => {
    if (held.current.some((e) => e.id === event.id)) return false;
    setEvents((list) => mergeEvents(list, [event]));
    setPhase("ready");
    setFresh((ids) => new Set(ids).add(event.id));
    window.setTimeout(() => {
      setFresh((ids) => {
        const next = new Set(ids);
        next.delete(event.id);
        return next;
      });
    }, FRESH_MS);
    return true;
  }, []);

  const clearLocal = useCallback(() => {
    setEvents([]);
    setCursor(null);
  }, []);

  return {
    events,
    phase,
    error,
    hasMore: cursor !== null,
    moreBusy,
    moreError,
    fresh,
    retry: () => load(),
    refetchNewest,
    loadOlder,
    addLive,
    clearLocal,
  };
}
