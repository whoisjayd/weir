import type { ReactNode } from "react";
import { Button } from "../../ui/Button";
import { CopyButton } from "../../ui/CopyButton";
import { Icon } from "../../ui/Icon";

interface InboxHeaderProps {
  name: string;
  url: string;
  onSettings(): void;
  children: ReactNode;
}

export function InboxHeader({ name, url, onSettings, children }: InboxHeaderProps) {
  return (
    <header className="inbox-head">
      <a className="btn btn-quiet" href="#/">
        <Icon name="back" />
        Inboxes
      </a>
      <h1 className="inbox-title">{name}</h1>
      <div className="inbox-ingest">
        <code className="mono" title={url}>
          {url}
        </code>
        <CopyButton text={url} what="ingest URL" label="Copy URL" small />
      </div>
      <div className="inbox-head-end">
        {children}
        <Button icon="settings" onClick={onSettings}>
          Settings
        </Button>
      </div>
    </header>
  );
}
