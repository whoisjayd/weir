import { useEffect, useRef, useState } from "react";
import { LiveConnection, type LiveHandlers, type LiveStatus } from "./connection";

type FeedHandlers = Omit<LiveHandlers, "onStatus">;

/** Keeps a live connection for the inbox while mounted; handlers may change every render. */
export function useLiveFeed(inboxId: string, token: string, handlers: FeedHandlers) {
  const [status, setStatus] = useState<LiveStatus>({ kind: "connecting" });
  const latest = useRef(handlers);
  latest.current = handlers;
  const connection = useRef<LiveConnection | null>(null);

  useEffect(() => {
    setStatus({ kind: "connecting" });
    const conn = new LiveConnection(inboxId, token, {
      onStatus: setStatus,
      onReady: () => latest.current.onReady(),
      onEvent: (event) => latest.current.onEvent(event),
      onCleared: () => latest.current.onCleared(),
      onUnauthorized: () => latest.current.onUnauthorized(),
      onDeleted: () => latest.current.onDeleted(),
    });
    connection.current = conn;
    conn.start();
    return () => conn.stop();
  }, [inboxId, token]);

  return { status, retryNow: () => connection.current?.retryNow() };
}
