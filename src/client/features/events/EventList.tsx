import { useEffect, useRef } from "react";
import type { WebhookEventSummary } from "../../../shared/contract";
import { Button } from "../../ui/Button";
import { EventRow } from "./EventRow";

interface EventListProps {
  events: WebhookEventSummary[];
  selectedId?: string;
  fresh: ReadonlySet<string>;
  now: number;
  hasMore: boolean;
  moreBusy: boolean;
  moreError: string | null;
  onSelect(id: string): void;
  onLoadOlder(): void;
}

export function EventList(props: EventListProps) {
  const { events, selectedId, fresh, now, hasMore, moreBusy, moreError } = props;
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!selectedId) return;
    const row = listRef.current?.querySelector<HTMLElement>(
      `[data-event-id="${CSS.escape(selectedId)}"]`,
    );
    row?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  return (
    <>
      <ul ref={listRef} className="ev-list" aria-label="Events, newest first">
        {events.map((event) => (
          <EventRow
            key={event.id}
            event={event}
            selected={event.id === selectedId}
            fresh={fresh.has(event.id)}
            now={now}
            onSelect={props.onSelect}
          />
        ))}
      </ul>
      {(hasMore || moreError) && (
        <div className="ev-more">
          {moreError && <p className="field-error">{moreError}</p>}
          <Button loading={moreBusy} onClick={props.onLoadOlder}>
            Load older events
          </Button>
        </div>
      )}
    </>
  );
}
