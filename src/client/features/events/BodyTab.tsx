import { useState } from "react";
import type { WebhookEvent } from "../../../shared/contract";
import { bodyByteLength, type DecodedBody } from "../../lib/body";
import { formatBytes } from "../../lib/format";
import { Banner } from "../../ui/Banner";
import { Button } from "../../ui/Button";
import { ScrollPre } from "../../ui/ScrollPre";
import { StateMessage } from "../../ui/StateMessage";
import { JsonTree } from "./JsonTree";

interface BodyTabProps {
  event: WebhookEvent;
  decoded: DecodedBody;
  onDownload(): void;
}

function TruncatedBanner({ event, decoded }: Pick<BodyTabProps, "event" | "decoded">) {
  return (
    <Banner tone="warning" title="Body truncated">
      Weir stored {formatBytes(bodyByteLength(decoded))} of the {formatBytes(event.originalSize)}{" "}
      this request sent. The rest was dropped, so downloads and cURL contain only the stored part.
    </Banner>
  );
}

function JsonBody({ decoded }: { decoded: Extract<DecodedBody, { kind: "json" }> }) {
  const [view, setView] = useState<"tree" | "raw">("tree");
  return (
    <>
      <div className="tab-toolbar">
        <Button small aria-pressed={view === "tree"} onClick={() => setView("tree")}>
          Tree
        </Button>
        <Button small aria-pressed={view === "raw"} onClick={() => setView("raw")}>
          Raw
        </Button>
      </div>
      {view === "tree" ? (
        <JsonTree value={decoded.value} />
      ) : (
        <ScrollPre className="payload">{decoded.text}</ScrollPre>
      )}
    </>
  );
}

function Payload({ decoded, onDownload }: Pick<BodyTabProps, "decoded" | "onDownload">) {
  if (decoded.kind === "empty") {
    return (
      <StateMessage title="Empty body">
        This request was sent without a body, so there is nothing to show.
      </StateMessage>
    );
  }
  if (decoded.kind === "json") return <JsonBody decoded={decoded} />;
  if (decoded.kind === "text") return <ScrollPre className="payload">{decoded.text}</ScrollPre>;
  return (
    <StateMessage title={`Binary body, ${formatBytes(decoded.bytes.length)}`}>
      <p>This body is not text, so it is not shown. Download it to get the exact bytes.</p>
      <div className="tab-toolbar">
        <Button icon="download" onClick={onDownload}>
          Download body
        </Button>
      </div>
    </StateMessage>
  );
}

export function BodyTab({ event, decoded, onDownload }: BodyTabProps) {
  return (
    <div className="tab-body">
      {event.truncated && <TruncatedBanner event={event} decoded={decoded} />}
      <Payload decoded={decoded} onDownload={onDownload} />
    </div>
  );
}
