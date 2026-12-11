import { useEffect, useState } from "react";
import { Button } from "../../ui/Button";
import type { LiveStatus } from "./connection";
import "./live.css";

function secondsLeft(retryAt: number): number {
  return Math.max(1, Math.ceil((retryAt - Date.now()) / 1000));
}

const LABELS = {
  connecting: "Connecting",
  live: "Live",
  offline: "Offline",
  failed: "Disconnected",
} as const;

export function ConnectionStatus({ status, onRetry }: { status: LiveStatus; onRetry(): void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (status.kind !== "reconnecting") return;
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [status.kind]);

  const label = status.kind === "reconnecting" ? "Reconnecting" : LABELS[status.kind];
  const canRetry = status.kind === "reconnecting" || status.kind === "failed";
  return (
    <div className="conn">
      <span className={`conn-dot conn-${status.kind}`} aria-hidden="true" />
      <span role="status">
        {label}
        {status.kind === "failed" && <span className="sr-only">. {status.message}</span>}
      </span>
      {status.kind === "reconnecting" && (
        <span className="conn-detail" aria-hidden="true">
          in {secondsLeft(status.retryAt)}s
        </span>
      )}
      {canRetry && (
        <Button small variant="quiet" onClick={onRetry}>
          Retry now
        </Button>
      )}
    </div>
  );
}
