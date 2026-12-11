import { useCallback, useEffect, useState } from "react";
import type { InboxDetail } from "../../../shared/contract";
import type { Api } from "../../lib/api";
import { describeError, isApiError } from "../../lib/errors";

export type InboxState =
  | { phase: "loading" }
  | { phase: "missing" }
  | { phase: "error"; message: string }
  | { phase: "ready"; inbox: InboxDetail };

export function useInbox(api: Api, inboxId: string) {
  const [state, setState] = useState<InboxState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt re-runs the fetch on retry
  useEffect(() => {
    setState({ phase: "loading" });
    const controller = new AbortController();
    api
      .getInbox(inboxId, controller.signal)
      .then(({ inbox }) => setState({ phase: "ready", inbox }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isApiError(error, "not_found") || isApiError(error, "gone")) {
          setState({ phase: "missing" });
        } else setState({ phase: "error", message: describeError(error) });
      });
    return () => controller.abort();
  }, [api, inboxId, attempt]);

  const update = useCallback((patch: Partial<InboxDetail>) => {
    setState((current) =>
      current.phase === "ready"
        ? { phase: "ready", inbox: { ...current.inbox, ...patch } }
        : current,
    );
  }, []);

  return { state, update, retry: () => setAttempt((n) => n + 1) };
}
