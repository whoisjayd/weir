import type { InboxSummary, QuotaLimits } from "../../../src/shared/contract.ts";
import type { CommandContext } from "../cli.ts";
import { UsageError } from "../errors.ts";
import { isoTime, localTime } from "../format.ts";
import { renderTable, sanitize } from "../output.ts";
import { connect, expectArray } from "./common.ts";

export async function inboxesCommand(ctx: CommandContext): Promise<void> {
  const { ui } = ctx;
  if (ctx.positionals.length > 0)
    throw new UsageError(`Unexpected argument "${ctx.positionals[0]}".`);
  const { client } = await connect(ctx);
  const response = await client.get<{ inboxes: InboxSummary[]; limits: QuotaLimits }>("/inboxes");

  const list = expectArray<InboxSummary>(response?.inboxes, "inboxes", client.baseUrl);
  if (ui.json) return ui.record(response);

  if (ui.plain) {
    for (const i of list) {
      ui.data(
        [i.id, i.name, isoTime(i.createdAt), isoTime(i.lastEventAt), String(i.approxCount)]
          .map(sanitize)
          .join("\t"),
      );
    }
    return;
  }

  if (list.length === 0) {
    ui.info("No inboxes yet. Create one in the dashboard.");
    return;
  }
  const lines = renderTable(
    [
      { header: "ID" },
      { header: "NAME", flex: true },
      { header: "EVENTS", align: "right" },
      { header: "LAST EVENT" },
    ],
    list.map((i) => [
      i.id,
      i.name,
      String(i.approxCount),
      i.lastEventAt === null ? "-" : localTime(i.lastEventAt),
    ]),
    ui.width,
  );
  const [header, ...rows] = lines;
  ui.data(ui.outColor("bold", header ?? ""));
  for (const row of rows) ui.data(row);
}
