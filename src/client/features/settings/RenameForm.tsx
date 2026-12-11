import { type FormEvent, useState } from "react";
import { LIMITS } from "../../../shared/constants";
import type { Api } from "../../lib/api";
import { describeError } from "../../lib/errors";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/Field";
import { useToast } from "../../ui/Toast";

interface RenameFormProps {
  api: Api;
  inboxId: string;
  name: string;
  onRenamed(name: string): void;
}

export function RenameForm({ api, inboxId, name, onRenamed }: RenameFormProps) {
  const [draft, setDraft] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { notify } = useToast();
  const trimmed = draft.trim();
  const invalid = trimmed === "" ? "Give the inbox a name." : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (invalid || trimmed === name) return;
    setBusy(true);
    setError(null);
    try {
      const { inbox } = await api.renameInbox(inboxId, trimmed);
      onRenamed(inbox.name);
      notify("Inbox renamed");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="settings-form" onSubmit={submit} noValidate>
      <TextField
        label="Name"
        value={draft}
        maxLength={LIMITS.inboxNameMaxChars}
        onChange={(e) => setDraft(e.target.value)}
        error={error ?? (draft !== name ? invalid : null)}
        hint={`${draft.length} of ${LIMITS.inboxNameMaxChars} characters`}
        autoComplete="off"
      />
      <div>
        <Button type="submit" loading={busy} disabled={trimmed === name || invalid !== null}>
          Save name
        </Button>
      </div>
    </form>
  );
}
