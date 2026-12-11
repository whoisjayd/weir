import { useState } from "react";
import { headersAsText, isMaskedHeader, sortedHeaders } from "../../lib/headers";
import { Button } from "../../ui/Button";
import { CopyButton } from "../../ui/CopyButton";
import { StateMessage } from "../../ui/StateMessage";
import { KeyValueTable } from "./KeyValueTable";

export function HeadersTab({ headers }: { headers: Record<string, string> }) {
  const [revealAll, setRevealAll] = useState(false);
  const rows = sortedHeaders(headers).map(([name, value]) => ({
    name,
    value,
    masked: isMaskedHeader(name),
  }));
  const sensitive = rows.filter((row) => row.masked).length;
  if (rows.length === 0) {
    return <StateMessage title="No headers">This request was stored without headers.</StateMessage>;
  }
  return (
    <div className="tab-body">
      <div className="tab-toolbar">
        <CopyButton
          text={() => headersAsText(headers)}
          what="all headers"
          label="Copy all headers"
        />
        {sensitive > 0 && (
          <Button
            icon={revealAll ? "eyeOff" : "eye"}
            aria-pressed={revealAll}
            onClick={() => setRevealAll(!revealAll)}
          >
            {revealAll ? "Hide" : "Reveal"} {sensitive} sensitive{" "}
            {sensitive === 1 ? "value" : "values"}
          </Button>
        )}
      </div>
      <KeyValueTable rows={rows} caption="Request headers" revealAll={revealAll} />
    </div>
  );
}
