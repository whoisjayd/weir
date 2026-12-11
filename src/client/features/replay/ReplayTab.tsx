import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { ReplayRecord } from "../../../shared/contract";
import type { Api } from "../../lib/api";
import { describeError, isApiError } from "../../lib/errors";
import { checkReplayTarget } from "../../lib/replayTarget";
import { Button } from "../../ui/Button";
import { CopyButton } from "../../ui/CopyButton";
import { TextField } from "../../ui/Field";
import { ScrollPre } from "../../ui/ScrollPre";
import { ReplayHistory } from "./ReplayHistory";
import "./replay.css";

interface ReplayTabProps {
  api: Api;
  inboxId: string;
  eventId: string;
  replays: ReplayRecord[];
  focusSignal: number;
  onReplayed(replay: ReplayRecord): void;
}

function useCountdown(until: number | null): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (until === null) return;
    const id = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, [until]);
  return until === null ? 0 : Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

export function ReplayTab(props: ReplayTabProps) {
  const { api, inboxId, eventId, replays, focusSignal, onReplayed } = props;
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [blockedUntil, setBlockedUntil] = useState<number | null>(null);
  const wait = useCountdown(blockedUntil);
  const inputWrap = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const cli = `weir forward ${inboxId} --to http://localhost:3000`;

  useEffect(() => {
    if (focusSignal > 0) inputWrap.current?.querySelector("input")?.focus();
  }, [focusSignal]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const check = checkReplayTarget(target);
    if (!check.ok) return setError(check.error);
    setBusy(true);
    setError(null);
    try {
      const { replay } = await api.replay(inboxId, eventId, check.url);
      onReplayed(replay);
    } catch (e) {
      if (isApiError(e, "rate_limited") && e.retryAfter)
        setBlockedUntil(Date.now() + e.retryAfter * 1000);
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tab-body">
      <form className="replay-form" onSubmit={submit} noValidate>
        <div ref={inputWrap} className="replay-input">
          <TextField
            label="Target URL"
            type="url"
            name="target"
            inputMode="url"
            placeholder="https://example.com/webhooks"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            error={error}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={hintId}
          />
        </div>
        <Button type="submit" variant="primary" icon="send" loading={busy} disabled={wait > 0}>
          {wait > 0 ? `Try again in ${wait}s` : "Send replay"}
        </Button>
      </form>
      <div className="replay-note" id={hintId}>
        <p>
          Replays are sent from Cloudflare's network, so they can only reach public URLs. To test
          against a server on your machine, forward live events with the CLI:
        </p>
        <div className="codeblock">
          <ScrollPre>{cli}</ScrollPre>
          <CopyButton text={cli} what="CLI command" small />
        </div>
      </div>
      <ReplayHistory replays={replays} />
    </div>
  );
}
