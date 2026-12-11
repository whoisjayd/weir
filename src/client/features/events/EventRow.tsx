import type { WebhookEventSummary } from "../../../shared/contract";
import { formatBytes, formatFullTime, relativeTime } from "../../lib/format";
import { normalizeQuery } from "../../lib/query";
import { MethodBadge } from "../../ui/Badge";

interface EventRowProps {
  event: WebhookEventSummary;
  selected: boolean;
  fresh: boolean;
  now: number;
  onSelect(id: string): void;
}

export function EventRow({ event, selected, fresh, now, onSelect }: EventRowProps) {
  return (
    <li className={fresh ? "ev-item is-fresh" : "ev-item"}>
      <button
        type="button"
        className="ev-row"
        data-event-id={event.id}
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(event.id)}
      >
        <span className="ev-line">
          <MethodBadge method={event.method} />
          <span className="ev-path mono">
            {event.path}
            {normalizeQuery(event.query)}
          </span>
        </span>
        <span className="ev-meta">
          <time
            dateTime={new Date(event.arrivedAt).toISOString()}
            title={formatFullTime(event.arrivedAt)}
          >
            {relativeTime(event.arrivedAt, now)}
          </time>
          <span>{formatBytes(event.originalSize)}</span>
          {event.truncated && <span className="tag tag-warn">Truncated</span>}
        </span>
      </button>
    </li>
  );
}
