import type { InboxDetail, InboxResponseConfig } from "../../../shared/contract";
import type { Api } from "../../lib/api";
import { pluralize } from "../../lib/format";
import { Dialog } from "../../ui/Dialog";
import { DangerZone } from "./DangerZone";
import { RenameForm } from "./RenameForm";
import { ResponseForm } from "./ResponseForm";
import "./settings.css";

interface SettingsDrawerProps {
  open: boolean;
  api: Api;
  inbox: InboxDetail;
  onClose(): void;
  onUpdate(patch: Partial<InboxDetail>): void;
  onCleared(): void;
  onDeleted(): void;
}

export function SettingsDrawer(props: SettingsDrawerProps) {
  const { api, inbox, onUpdate } = props;
  return (
    <Dialog open={props.open} onClose={props.onClose} title="Inbox settings" variant="drawer">
      <section className="settings-section" aria-labelledby="set-name">
        <h3 id="set-name">General</h3>
        <RenameForm
          api={api}
          inboxId={inbox.id}
          name={inbox.name}
          onRenamed={(name) => onUpdate({ name })}
        />
      </section>
      <section className="settings-section" aria-labelledby="set-response">
        <h3 id="set-response">Response to senders</h3>
        <p className="field-hint">What Weir sends back when a request arrives at this inbox.</p>
        <ResponseForm
          api={api}
          inboxId={inbox.id}
          response={inbox.response}
          onSaved={(response: InboxResponseConfig) => onUpdate({ response })}
        />
      </section>
      <section className="settings-section" aria-labelledby="set-retention">
        <h3 id="set-retention">Retention</h3>
        <p>
          Events are kept for {pluralize(inbox.retentionDays, "day")} or until the inbox holds{" "}
          {inbox.maxEventsPerInbox} events, whichever comes first. Older events are deleted
          automatically.
        </p>
      </section>
      <section className="settings-section" aria-labelledby="set-danger">
        <h3 id="set-danger">Clear or delete</h3>
        <DangerZone
          api={api}
          inboxId={inbox.id}
          inboxName={inbox.name}
          onCleared={props.onCleared}
          onDeleted={props.onDeleted}
        />
      </section>
    </Dialog>
  );
}
