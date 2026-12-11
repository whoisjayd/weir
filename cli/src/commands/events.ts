import { LIMITS } from "../../../src/shared/constants.ts";
import type { EventsPage, WebhookEventSummary } from "../../../src/shared/contract.ts";
import type { CommandContext } from "../cli.ts";
import { UsageError } from "../errors.ts";
import { eventTarget, humanSize, localTime, plainEvent } from "../format.ts";
import { renderTable } from "../output.ts";
import { connect, expectArray, inboxArg } from "./common.ts";

export async function eventsCommand(ctx: CommandContext): Promise<void> {
  const { ui, options } = ctx;

  let limit: string | undefined;
  if (typeof options.limit === "string") {
    const n = Number(options.limit);
    if (!Number.isInteger(n) || n < 1 || n > LIMITS.pageSizeMax) {
      throw new UsageError(`--limit must be a whole number from 1 to ${LIMITS.pageSizeMax}.`);
    }
    limit = String(n);
  }
  const before = typeof options.before === "string" ? options.before : undefined;

  const { client, config } = await connect(ctx);
  const inbox = inboxArg(ctx, config);
  const page = await client.get<EventsPage>(`/inboxes/${encodeURIComponent(inbox)}/events`, {
    limit,
    before,
  });

  const list = expectArray<WebhookEventSummary>(page?.events, "events", client.baseUrl);
  if (ui.json) return ui.record(page);

  if (ui.plain) {
    for (const event of list) ui.data(plainEvent(event));
  } else if (list.length === 0) {
    ui.info("No events yet.");
  } else {
    const [header, ...rows] = renderTable(
      [
        { header: "ID" },
        { header: "TIME" },
        { header: "METHOD" },
        { header: "PATH", flex: true },
        { header: "TYPE", flex: true },
        { header: "SIZE", align: "right" },
      ],
      list.map((e) => [
        e.id,
        localTime(e.arrivedAt),
        e.method,
        eventTarget(e),
        e.contentType ?? "-",
        humanSize(e.originalSize) + (e.truncated ? "+" : ""),
      ]),
      ui.width,
    );
    ui.data(ui.outColor("bold", header ?? ""));
    for (const row of rows) ui.data(row);
  }
  if (page.nextCursor) ui.info(`More events: weir events ${inbox} --before ${page.nextCursor}`);
}
