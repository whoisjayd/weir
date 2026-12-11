import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { LIMITS } from "../../../shared/constants";
import type { InboxSummary } from "../../../shared/contract";
import { ingestUrl } from "../../lib/curl";
import { describeError, isApiError } from "../../lib/errors";
import { formatBytes, pluralize, relativeTime } from "../../lib/format";
import { useNow } from "../../lib/useNow";
import { navigate } from "../../lib/useRoute";
import { Button } from "../../ui/Button";
import { CopyButton } from "../../ui/CopyButton";
import { TextField } from "../../ui/Field";
import { SkeletonRows, StateMessage } from "../../ui/StateMessage";
import { useAuth } from "../auth/AuthContext";
import "./inboxes.css";

function useInboxList() {
  const { api } = useAuth();
  const [inboxes, setInboxes] = useState<InboxSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    (signal?: AbortSignal) => {
      setError(null);
      api
        .listInboxes(signal)
        .then((result) => setInboxes(result.inboxes))
        .catch((e: unknown) => {
          if (!signal?.aborted) setError(describeError(e));
        });
    },
    [api],
  );
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);
  return { inboxes, error, retry: () => load() };
}

function CreateForm({ full }: { full: boolean }) {
  const { api } = useAuth();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "")
      return setError("Give the inbox a name, for example the service that will send to it.");
    setBusy(true);
    setError(null);
    try {
      const { inbox } = await api.createInbox(name.trim());
      navigate({ name: "inbox", inboxId: inbox.id });
    } catch (e) {
      setError(
        isApiError(e, "limit_reached")
          ? `You have reached the limit of ${LIMITS.maxInboxes} inboxes. Delete one you no longer use, then try again.`
          : describeError(e),
      );
      setBusy(false);
    }
  };

  return (
    <form className="create-form" onSubmit={submit} noValidate>
      <TextField
        label="New inbox name"
        placeholder="Stripe test webhooks"
        value={name}
        maxLength={LIMITS.inboxNameMaxChars}
        onChange={(e) => setName(e.target.value)}
        error={error}
        disabled={full}
        autoComplete="off"
      />
      <Button type="submit" variant="primary" icon="plus" loading={busy} disabled={full}>
        Create inbox
      </Button>
    </form>
  );
}

function InboxRow({ inbox, now }: { inbox: InboxSummary; now: number }) {
  const url = ingestUrl(window.location.origin, inbox.id);
  return (
    <li className="inbox-row">
      <div className="inbox-main">
        <a className="inbox-name" href={`#/inbox/${encodeURIComponent(inbox.id)}`}>
          {inbox.name}
        </a>
        <p className="inbox-meta">
          {inbox.lastEventAt
            ? `Last request ${relativeTime(inbox.lastEventAt, now)}`
            : "No requests yet"}
          {inbox.approxCount > 0 && (
            <span>about {pluralize(inbox.approxCount, "event")} stored</span>
          )}
        </p>
      </div>
      <div className="inbox-url">
        <code className="mono">{url}</code>
        <CopyButton text={url} what="ingest URL" small />
      </div>
    </li>
  );
}

export function InboxesPage() {
  const { limits } = useAuth();
  const { inboxes, error, retry } = useInboxList();
  const now = useNow(30_000);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const full = inboxes !== null && inboxes.length >= limits.maxInboxes;

  return (
    <div className="page">
      <div className="page-head">
        <h1 ref={heading} tabIndex={-1}>
          Inboxes
        </h1>
        {inboxes && (
          <p className="page-count">
            {inboxes.length} of {limits.maxInboxes}
          </p>
        )}
      </div>
      <CreateForm full={full} />
      {error && (
        <StateMessage
          role="alert"
          title="Could not load your inboxes"
          actions={<Button onClick={retry}>Try again</Button>}
        >
          {error}
        </StateMessage>
      )}
      {!error && inboxes === null && <SkeletonRows count={4} />}
      {inboxes?.length === 0 && (
        <StateMessage title="No inboxes yet">
          An inbox gives you a URL that accepts any HTTP request and shows it here the moment it
          arrives. Name one above to create it.
        </StateMessage>
      )}
      {inboxes && inboxes.length > 0 && (
        <ul className="inbox-list" aria-label="Your inboxes">
          {inboxes.map((inbox) => (
            <InboxRow key={inbox.id} inbox={inbox} now={now} />
          ))}
        </ul>
      )}
      <p className="page-foot">
        Each inbox keeps up to {limits.maxEventsPerInbox} events for{" "}
        {pluralize(limits.retentionDays, "day")}, with bodies up to{" "}
        {formatBytes(limits.maxBodyBytes)}.
      </p>
    </div>
  );
}
