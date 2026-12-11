import type { WebhookEventSummary } from "../../../shared/contract";
import { formatBytes, formatFullTime } from "../../lib/format";
import { normalizeQuery } from "../../lib/query";
import { MethodBadge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { CopyButton } from "../../ui/CopyButton";

interface DetailHeaderProps {
  summary: WebhookEventSummary;
  canCopyCurl: boolean;
  bodyText: string | null;
  canDownload: boolean;
  canNewer: boolean;
  canOlder: boolean;
  onMove(step: 1 | -1): void;
  onBack(): void;
  onCopyCurl(): void;
  onDownload(): void;
}

export function DetailHeader(props: DetailHeaderProps) {
  const { summary } = props;
  return (
    <header className="dt-head">
      <div className="dt-top">
        <Button className="dt-back" variant="quiet" icon="back" onClick={props.onBack}>
          Events
        </Button>
        <h2 className="dt-title">
          <MethodBadge method={summary.method} />
          <span className="mono dt-path">
            {summary.path}
            {normalizeQuery(summary.query)}
          </span>
        </h2>
        <div className="dt-nav">
          <Button
            variant="quiet"
            icon="up"
            iconOnly="Newer event (k)"
            disabled={!props.canNewer}
            onClick={() => props.onMove(-1)}
          />
          <Button
            variant="quiet"
            icon="down"
            iconOnly="Older event (j)"
            disabled={!props.canOlder}
            onClick={() => props.onMove(1)}
          />
        </div>
      </div>
      <p className="dt-meta">
        <span>{formatFullTime(summary.arrivedAt)}</span>
        <span>{formatBytes(summary.originalSize)}</span>
        <span className="mono">{summary.contentType ?? "no content type"}</span>
        {summary.truncated && <span className="tag tag-warn">Truncated</span>}
      </p>
      <div className="dt-actions">
        <Button icon="copy" disabled={!props.canCopyCurl} onClick={props.onCopyCurl}>
          Copy cURL
        </Button>
        <CopyButton
          text={props.bodyText ?? ""}
          what="body"
          label="Copy body"
          disabled={props.bodyText === null}
        />
        <Button icon="download" disabled={!props.canDownload} onClick={props.onDownload}>
          Download body
        </Button>
      </div>
    </header>
  );
}
