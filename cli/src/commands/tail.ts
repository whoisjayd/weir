import type { WebhookEventSummary } from "../../../src/shared/contract.ts";
import type { CommandContext } from "../cli.ts";
import { eventTarget, humanSize, localTime, plainEvent } from "../format.ts";
import { probeInbox, runLive } from "../live.ts";
import { sanitize, truncate, visibleLength } from "../output.ts";
import { connect, inboxArg } from "./common.ts";

/** One human line for an arriving event: time, method, path (truncated to fit), size, id. */
export function humanEventLine(ctx: CommandContext, event: WebhookEventSummary): string {
  const { ui } = ctx;
  const time = localTime(event.arrivedAt);
  const method = event.method.padEnd(6);
  const tail = `  ${humanSize(event.originalSize)}${event.truncated ? "+" : ""}  ${sanitize(event.id)}`;
  const room = Math.max(
    8,
    ui.width - visibleLength(time) - 1 - method.length - 1 - visibleLength(tail),
  );
  const target = truncate(sanitize(eventTarget(event)), room);
  const sizeAndId = `  ${humanSize(event.originalSize)}${event.truncated ? "+" : ""}  ${ui.outColor("dim", sanitize(event.id))}`;
  return `${ui.outColor("dim", time)} ${ui.outColor("bold", sanitize(method))} ${target}${sizeAndId}`;
}

export async function tailCommand(ctx: CommandContext): Promise<void> {
  const { io, ui } = ctx;
  const { client, token, config } = await connect(ctx);
  const inbox = inboxArg(ctx, config);
  await probeInbox(client, inbox);

  await runLive(io, client, token, inbox, {
    onReady: (first) => {
      if (first) ui.info(`Listening on ${inbox}. Press Ctrl+C to stop.`);
    },
    onEvent: (event) => {
      if (ui.json) ui.record({ type: "event", event });
      else if (ui.plain) ui.data(plainEvent(event));
      else ui.data(humanEventLine(ctx, event));
    },
    onCleared: () => {
      if (ui.json) ui.record({ type: "cleared" });
      else ui.info("Inbox cleared.");
    },
    onStatus: (message) => ui.info(message),
  });
}
