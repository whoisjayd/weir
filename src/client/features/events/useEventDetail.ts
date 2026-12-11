import { useCallback, useEffect, useState } from "react";
import type { ReplayRecord } from "../../../shared/contract";
import type { Api, EventDetail } from "../../lib/api";
import { describeError, isApiError } from "../../lib/errors";

export type DetailState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "missing" }
  | { phase: "error"; message: string }
  | { phase: "ready"; detail: EventDetail };

/** Full event (headers, body, replay history) for the selected id. */
export function useEventDetail(api: Api, inboxId: string, eventId: string | undefined) {
  const [state, setState] = useState<DetailState>({ phase: "idle" });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt re-runs the fetch on retry
  useEffect(() => {
    if (!eventId) {
      setState({ phase: "idle" });
      return;
    }
    setState({ phase: "loading" });
    const controller = new AbortController();
    api
      .getEvent(inboxId, eventId, controller.signal)
      .then((detail) => setState({ phase: "ready", detail }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isApiError(error, "not_found") || isApiError(error, "gone")) {
          setState({ phase: "missing" });
        } else setState({ phase: "error", message: describeError(error) });
      });
    return () => controller.abort();
  }, [api, inboxId, eventId, attempt]);

  const addReplay = useCallback((replay: ReplayRecord) => {
    setState((current) =>
      current.phase === "ready"
        ? {
            phase: "ready",
            detail: { ...current.detail, replays: [replay, ...current.detail.replays] },
          }
        : current,
    );
  }, []);

  return { state, addReplay, retry: () => setAttempt((n) => n + 1) };
}
