import { useState } from "react";
import type { InboxDetail } from "../../../shared/contract";
import { ingestUrl } from "../../lib/curl";
import { isFiltering } from "../../lib/events";
import { useNow } from "../../lib/useNow";
import { navigate } from "../../lib/useRoute";
import { Button } from "../../ui/Button";
import { SkeletonRows, StateMessage } from "../../ui/StateMessage";
import { useToast } from "../../ui/Toast";
import { useAuth } from "../auth/AuthContext";
import { useInbox } from "../inboxes/useInbox";
import { ConnectionStatus } from "../live/ConnectionStatus";
import { SettingsDrawer } from "../settings/SettingsDrawer";
import { ShortcutsDialog } from "../shortcuts/ShortcutsDialog";
import { EmptyInbox } from "./EmptyInbox";
import { EventDetail } from "./EventDetail";
import { EventFilterBar } from "./EventFilterBar";
import { EventList } from "./EventList";
import { InboxHeader } from "./InboxHeader";
import { type InboxScreen, useInboxScreen } from "./useInboxScreen";
import "./events.css";

interface InboxViewProps {
  inboxId: string;
  eventId?: string;
}

export function InboxView({ inboxId, eventId }: InboxViewProps) {
  const { api } = useAuth();
  const inbox = useInbox(api, inboxId);
  const { state } = inbox;
  if (state.phase === "loading") return <SkeletonRows count={3} />;
  if (state.phase === "missing") {
    return (
      <StateMessage
        title="This inbox does not exist"
        actions={<Button onClick={() => navigate({ name: "inboxes" })}>Back to inboxes</Button>}
      >
        It may have been deleted, or the link is wrong.
      </StateMessage>
    );
  }
  if (state.phase === "error") {
    return (
      <StateMessage
        role="alert"
        title="Could not load this inbox"
        actions={<Button onClick={inbox.retry}>Try again</Button>}
      >
        {state.message}
      </StateMessage>
    );
  }
  return <LoadedInbox inbox={state.inbox} eventId={eventId} onUpdate={inbox.update} />;
}

interface LoadedProps {
  inbox: InboxDetail;
  eventId?: string;
  onUpdate(patch: Partial<InboxDetail>): void;
}

function LoadedInbox({ inbox, eventId, onUpdate }: LoadedProps) {
  const screen = useInboxScreen(inbox.id, eventId, inbox.name);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { notify } = useToast();
  const url = ingestUrl(window.location.origin, inbox.id);
  const empty = screen.store.phase === "ready" && screen.store.events.length === 0;

  return (
    <div className="inbox-view" data-view={eventId ? "detail" : "list"}>
      <InboxHeader name={inbox.name} url={url} onSettings={() => setSettingsOpen(true)}>
        <ConnectionStatus status={screen.live.status} onRetry={screen.live.retryNow} />
      </InboxHeader>
      {empty ? (
        <div className="detail-scroll">
          <EmptyInbox url={url} />
        </div>
      ) : (
        <Panes screen={screen} eventId={eventId} inboxId={inbox.id} />
      )}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {screen.announcement}
      </p>
      <SettingsDrawer
        open={settingsOpen}
        api={screen.api}
        inbox={inbox}
        onClose={() => setSettingsOpen(false)}
        onUpdate={onUpdate}
        onCleared={() => {
          screen.store.clearLocal();
          navigate({ name: "inbox", inboxId: inbox.id }, { replace: true });
          setSettingsOpen(false);
          notify("Events cleared");
        }}
        onDeleted={() => {
          setSettingsOpen(false);
          navigate({ name: "inboxes" }, { replace: true });
          notify("Inbox deleted");
        }}
      />
      <ShortcutsDialog open={screen.shortcutsOpen} onClose={() => screen.setShortcutsOpen(false)} />
    </div>
  );
}

function Panes({
  screen,
  eventId,
  inboxId,
}: {
  screen: InboxScreen;
  eventId?: string;
  inboxId: string;
}) {
  const { store, filtered, filter } = screen;
  const now = useNow();
  const selected = store.events.find((e) => e.id === eventId);
  const index = filtered.findIndex((e) => e.id === eventId);
  return (
    <div className="panes" data-view={eventId ? "detail" : "list"}>
      <section className="list-pane" aria-label="Events">
        <EventFilterBar
          filter={filter}
          methods={screen.methods}
          onChange={screen.setFilter}
          inputRef={screen.filterInput}
        />
        <FilterStatus screen={screen} />
        <div className="list-scroll">
          <ListBody screen={screen} eventId={eventId} now={now} />
        </div>
      </section>
      <section className="detail-pane" aria-label="Event details">
        <div className="detail-scroll">
          {selected ? (
            <EventDetail
              api={screen.api}
              inboxId={inboxId}
              summary={selected}
              state={screen.detail.state}
              tab={screen.tab}
              focusReplay={screen.focusReplay}
              canNewer={index > 0}
              canOlder={index !== -1 && index < filtered.length - 1}
              onTab={screen.setTab}
              onMove={screen.move}
              onBack={screen.back}
              onCopyCurl={screen.copyCurl}
              onReplayed={screen.detail.addReplay}
              onRetry={screen.detail.retry}
            />
          ) : (
            <Placeholder missing={eventId !== undefined && store.phase === "ready"} />
          )}
        </div>
      </section>
    </div>
  );
}

function Placeholder({ missing }: { missing: boolean }) {
  return (
    <div className="detail-placeholder">
      <p className="detail-title">{missing ? "That event is no longer here" : "Select an event"}</p>
      <p>
        {missing
          ? "It was cleared, aged out, or is outside the loaded events. Pick one from the list."
          : "Pick a request from the list to see its body, headers and query. Press j and k to move through the list."}
      </p>
    </div>
  );
}

function FilterStatus({ screen }: { screen: InboxScreen }) {
  const { store, filtered, filter } = screen;
  if (!isFiltering(filter)) return null;
  return (
    <p className="ev-status" role="status">
      Showing {filtered.length} of {store.events.length} loaded events.
      {store.hasMore && " Load older events to search further back."}
    </p>
  );
}

function ListBody({
  screen,
  eventId,
  now,
}: {
  screen: InboxScreen;
  eventId?: string;
  now: number;
}) {
  const { store, filtered, filter } = screen;
  if (store.phase === "loading") return <SkeletonRows />;
  if (store.phase === "error") {
    return (
      <StateMessage
        role="alert"
        title="Could not load events"
        actions={<Button onClick={store.retry}>Try again</Button>}
      >
        {store.error}
      </StateMessage>
    );
  }
  return (
    <>
      {filtered.length === 0 && isFiltering(filter) && (
        <StateMessage
          title="No loaded events match"
          actions={
            <Button onClick={() => screen.setFilter({ method: "", text: "" })}>Clear filter</Button>
          }
        >
          Try a different path or method.
        </StateMessage>
      )}
      <EventList
        events={filtered}
        selectedId={eventId}
        fresh={store.fresh}
        now={now}
        hasMore={store.hasMore}
        moreBusy={store.moreBusy}
        moreError={store.moreError}
        onSelect={screen.select}
        onLoadOlder={store.loadOlder}
      />
    </>
  );
}
