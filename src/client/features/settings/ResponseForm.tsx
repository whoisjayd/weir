import { type FormEvent, useId, useState } from "react";
import { LIMITS } from "../../../shared/constants";
import type { InboxResponseConfig } from "../../../shared/contract";
import type { Api } from "../../lib/api";
import { describeError } from "../../lib/errors";
import {
  byteLength,
  hasErrors,
  type ResponseDraft,
  validateResponse,
} from "../../lib/responseForm";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/Field";
import { useToast } from "../../ui/Toast";

interface ResponseFormProps {
  api: Api;
  inboxId: string;
  response: InboxResponseConfig;
  onSaved(response: InboxResponseConfig): void;
}

function toDraft(response: InboxResponseConfig): ResponseDraft {
  return {
    status: String(response.status),
    contentType: response.contentType,
    body: response.body ?? "",
    useDefault: response.body === null,
  };
}

function toConfig(draft: ResponseDraft): InboxResponseConfig {
  return {
    status: Number(draft.status),
    contentType: draft.contentType.trim(),
    body: draft.useDefault ? null : draft.body,
  };
}

export function ResponseForm({ api, inboxId, response, onSaved }: ResponseFormProps) {
  const [draft, setDraft] = useState(() => toDraft(response));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { notify } = useToast();
  const bodyId = useId();
  const errors = validateResponse(draft);
  const size = byteLength(draft.body);
  const set = (patch: Partial<ResponseDraft>) => setDraft({ ...draft, ...patch });
  const dirty = JSON.stringify(toConfig(draft)) !== JSON.stringify(response);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (hasErrors(errors) || !dirty) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await api.setResponse(inboxId, toConfig(draft));
      onSaved(saved.response);
      notify("Response saved");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="settings-form" onSubmit={submit} noValidate>
      <div className="settings-row">
        <TextField
          label="Status code"
          type="number"
          inputMode="numeric"
          min={LIMITS.customResponseStatusMin}
          max={LIMITS.customResponseStatusMax}
          value={draft.status}
          error={errors.status}
          onChange={(e) => set({ status: e.target.value })}
        />
        <TextField
          label="Content type"
          value={draft.contentType}
          error={errors.contentType}
          onChange={(e) => set({ contentType: e.target.value })}
          spellCheck={false}
        />
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={draft.useDefault}
          onChange={(e) => set({ useDefault: e.target.checked })}
        />
        <span>Use Weir's default JSON acknowledgement as the body</span>
      </label>
      <div className="field">
        <label className="field-label" htmlFor={bodyId}>
          Response body
        </label>
        <textarea
          id={bodyId}
          className="input"
          value={draft.body}
          disabled={draft.useDefault}
          aria-invalid={errors.body ? true : undefined}
          onChange={(e) => set({ body: e.target.value })}
          spellCheck={false}
          rows={5}
        />
        <div className={errors.body ? "field-error" : "field-hint"}>
          {errors.body ?? `${size} of ${LIMITS.customResponseMaxBytes} bytes`}
        </div>
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div>
        <Button
          type="submit"
          variant="primary"
          loading={busy}
          disabled={!dirty || hasErrors(errors)}
        >
          Save response
        </Button>
      </div>
    </form>
  );
}
