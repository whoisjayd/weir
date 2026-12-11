import { useCallback } from "react";
import type { WebhookEvent } from "../../../shared/contract";
import { buildCurl } from "../../lib/curl";
import { useToast } from "../../ui/Toast";
import { useClipboard } from "../../ui/useClipboard";

/** Copies the selected event as a curl command; also used by the `c` shortcut. */
export function useCurlCopy(event: WebhookEvent | undefined, inboxId: string) {
  const copy = useClipboard();
  const { notify } = useToast();
  return useCallback(() => {
    if (!event) {
      notify("Select an event and wait for it to load, then copy as cURL.");
      return;
    }
    const { command, bodyOmitted } = buildCurl(event, window.location.origin, inboxId);
    void copy(command, bodyOmitted ? "cURL command (binary body left out)" : "cURL command");
  }, [event, inboxId, copy, notify]);
}
