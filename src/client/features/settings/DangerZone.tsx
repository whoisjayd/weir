import { useState } from "react";
import type { Api } from "../../lib/api";
import { describeError } from "../../lib/errors";
import { Button } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/ConfirmDialog";

type Pending = "clear" | "delete" | null;

interface DangerZoneProps {
  api: Api;
  inboxId: string;
  inboxName: string;
  onCleared(): void;
  onDeleted(): void;
}

export function DangerZone({ api, inboxId, inboxName, onCleared, onDeleted }: DangerZoneProps) {
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setPending(null);
    setError(null);
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      if (pending === "clear") {
        await api.clearEvents(inboxId);
        onCleared();
      } else {
        await api.deleteInbox(inboxId);
        onDeleted();
      }
      setPending(null);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="danger-row">
        <p>Remove every captured event and replay record. The inbox and its URL stay.</p>
        <Button variant="danger" onClick={() => setPending("clear")}>
          Clear events
        </Button>
      </div>
      <div className="danger-row">
        <p>Delete this inbox, its events and its URL. This cannot be undone.</p>
        <Button variant="danger" icon="trash" onClick={() => setPending("delete")}>
          Delete inbox
        </Button>
      </div>
      <ConfirmDialog
        open={pending === "clear"}
        title="Clear all events?"
        confirmLabel="Clear events"
        busy={busy}
        error={error}
        onConfirm={confirm}
        onCancel={close}
      >
        <p>
          This permanently deletes every event and replay record in <strong>{inboxName}</strong>.
          New requests will still be captured.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={pending === "delete"}
        title="Delete this inbox?"
        confirmLabel="Delete inbox"
        busy={busy}
        error={error}
        onConfirm={confirm}
        onCancel={close}
      >
        <p>
          <strong>{inboxName}</strong> will be deleted for good, along with its events. The URL
          stops working immediately, and anything still sending to it will get errors.
        </p>
        <p>This cannot be undone.</p>
      </ConfirmDialog>
    </>
  );
}
