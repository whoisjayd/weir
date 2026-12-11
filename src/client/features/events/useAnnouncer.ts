import { useCallback, useEffect, useRef, useState } from "react";
import { eventLabel } from "../../lib/events";

const BATCH_MS = 500;

/** Politely announces new events; a burst becomes one message such as "3 new events". */
export function useAnnouncer() {
  const [message, setMessage] = useState("");
  const pending = useRef<string[]>([]);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const announce = useCallback((event: { method: string; path: string }) => {
    pending.current.push(eventLabel(event));
    if (timer.current !== undefined) return;
    timer.current = window.setTimeout(() => {
      const labels = pending.current;
      pending.current = [];
      timer.current = undefined;
      const latest = labels[labels.length - 1] ?? "";
      setMessage(
        labels.length === 1
          ? `${latest} received`
          : `${labels.length} new events, latest ${latest}`,
      );
    }, BATCH_MS);
  }, []);

  return { message, announce };
}
