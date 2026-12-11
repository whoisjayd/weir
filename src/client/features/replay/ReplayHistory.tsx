import type { ReplayRecord } from "../../../shared/contract";
import { formatDuration, relativeTime } from "../../lib/format";
import { useNow } from "../../lib/useNow";
import { ScrollPre } from "../../ui/ScrollPre";

function Outcome({ replay }: { replay: ReplayRecord }) {
  if (replay.error || replay.status === null) return <span className="tag tag-bad">Failed</span>;
  const ok = replay.status >= 200 && replay.status < 300;
  return <span className={ok ? "tag tag-ok" : "tag tag-warn"}>HTTP {replay.status}</span>;
}

export function ReplayHistory({ replays }: { replays: ReplayRecord[] }) {
  const now = useNow(30_000);
  if (replays.length === 0) {
    return (
      <p className="replay-empty">
        No replays yet. Each replay is listed here with the response status, how long it took and
        the start of the response body.
      </p>
    );
  }
  return (
    <section aria-label="Replay history">
      <h3>Replay history</h3>
      <ul className="replay-list">
        {replays.map((replay) => (
          <li key={replay.id} className="replay-item">
            <div className="replay-head">
              <Outcome replay={replay} />
              <span>{formatDuration(replay.durationMs)}</span>
              <span className="replay-time">{relativeTime(replay.createdAt, now)}</span>
            </div>
            <p className="mono replay-target">{replay.targetUrl}</p>
            {replay.error && <p className="field-error">{replay.error}</p>}
            {replay.responseSnippet && (
              <ScrollPre className="payload">{replay.responseSnippet}</ScrollPre>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
