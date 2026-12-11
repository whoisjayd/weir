import { type ReactNode, useMemo } from "react";
import type { ReplayRecord, WebhookEventSummary } from "../../../shared/contract";
import type { Api } from "../../lib/api";
import { bodyFilename, decodeBody } from "../../lib/body";
import { downloadBytes } from "../../lib/download";
import { parseQuery } from "../../lib/query";
import { Button } from "../../ui/Button";
import { SkeletonRows, StateMessage } from "../../ui/StateMessage";
import { TabPanel, Tabs } from "../../ui/Tabs";
import { ReplayTab } from "../replay/ReplayTab";
import { BodyTab } from "./BodyTab";
import { DetailHeader } from "./DetailHeader";
import { HeadersTab } from "./HeadersTab";
import { QueryTab } from "./QueryTab";
import type { DetailState } from "./useEventDetail";
import "./detail.css";

export type DetailTab = "body" | "headers" | "query" | "replay";

interface EventDetailProps {
  api: Api;
  inboxId: string;
  summary: WebhookEventSummary;
  state: DetailState;
  tab: DetailTab;
  focusReplay: number;
  canNewer: boolean;
  canOlder: boolean;
  onTab(tab: DetailTab): void;
  onMove(step: 1 | -1): void;
  onBack(): void;
  onCopyCurl(): void;
  onReplayed(replay: ReplayRecord): void;
  onRetry(): void;
}

const PREFIX = "detail";

export function EventDetail(props: EventDetailProps) {
  const { summary, state, tab } = props;
  const event = state.phase === "ready" ? state.detail.event : undefined;
  const decoded = useMemo(() => (event ? decodeBody(event) : null), [event]);
  const tabs = [
    { id: "body", label: "Body" },
    {
      id: "headers",
      label: "Headers",
      count: event ? Object.keys(event.headers).length : undefined,
    },
    { id: "query", label: "Query", count: event ? parseQuery(event.query).length : undefined },
    {
      id: "replay",
      label: "Replay",
      count: state.phase === "ready" ? state.detail.replays.length : undefined,
    },
  ];

  const download = () => {
    if (!event || !decoded || decoded.kind === "empty") return;
    downloadBytes(
      decoded.bytes,
      bodyFilename(event.id, decoded, event.contentType),
      event.contentType,
    );
  };
  const bodyText =
    decoded && (decoded.kind === "json" || decoded.kind === "text") ? decoded.text : null;
  const hasBody = decoded !== null && decoded.kind !== "empty";

  return (
    <div className="dt">
      <DetailHeader
        summary={summary}
        canCopyCurl={event !== undefined}
        bodyText={bodyText}
        canDownload={hasBody}
        canNewer={props.canNewer}
        canOlder={props.canOlder}
        onMove={props.onMove}
        onBack={props.onBack}
        onCopyCurl={props.onCopyCurl}
        onDownload={download}
      />
      <div className="dt-tabs">
        <Tabs
          label="Event details"
          tabs={tabs}
          selected={tab}
          onSelect={(id) => props.onTab(id as DetailTab)}
          idPrefix={PREFIX}
        />
      </div>
      <TabPanel idPrefix={PREFIX} selected={tab}>
        {renderPanel(props, decoded, download)}
      </TabPanel>
    </div>
  );
}

function renderPanel(
  props: EventDetailProps,
  decoded: ReturnType<typeof decodeBody> | null,
  download: () => void,
): ReactNode {
  const { state, tab } = props;
  if (state.phase === "loading" || state.phase === "idle") return <SkeletonRows count={4} />;
  if (state.phase === "missing") {
    return (
      <StateMessage title="This event is gone">
        It was cleared or aged out of retention. Pick another event from the list.
      </StateMessage>
    );
  }
  if (state.phase === "error") {
    return (
      <StateMessage
        role="alert"
        title="Could not load this event"
        actions={<Button onClick={props.onRetry}>Try again</Button>}
      >
        {state.message}
      </StateMessage>
    );
  }
  const { event, replays } = state.detail;
  if (tab === "headers") return <HeadersTab headers={event.headers} />;
  if (tab === "query") return <QueryTab query={event.query} />;
  if (tab === "replay") {
    return (
      <ReplayTab
        api={props.api}
        inboxId={props.inboxId}
        eventId={event.id}
        replays={replays}
        focusSignal={props.focusReplay}
        onReplayed={props.onReplayed}
      />
    );
  }
  return decoded ? <BodyTab event={event} decoded={decoded} onDownload={download} /> : null;
}
