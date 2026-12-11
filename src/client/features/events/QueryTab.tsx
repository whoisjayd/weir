import { parseQuery } from "../../lib/query";
import { StateMessage } from "../../ui/StateMessage";
import { KeyValueTable } from "./KeyValueTable";

export function QueryTab({ query }: { query: string }) {
  const rows = parseQuery(query).map((pair) => ({ name: pair.key, value: pair.value }));
  if (rows.length === 0) {
    return (
      <StateMessage title="No query parameters">
        This request had nothing after the <code>?</code> in its URL.
      </StateMessage>
    );
  }
  return (
    <div className="tab-body">
      <p className="mono kv-raw">{query.startsWith("?") ? query : `?${query}`}</p>
      <KeyValueTable rows={rows} caption="Query parameters" />
    </div>
  );
}
