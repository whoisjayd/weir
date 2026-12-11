import { sampleCurl } from "../../lib/curl";
import { CopyButton } from "../../ui/CopyButton";
import { ScrollPre } from "../../ui/ScrollPre";

export function EmptyInbox({ url }: { url: string }) {
  const curl = sampleCurl(url);
  return (
    <div className="empty-inbox">
      <h2>Waiting for the first request</h2>
      <p>
        This inbox accepts any method, path and query string. Send a test request and it appears
        here as it arrives.
      </p>
      <div className="codeblock">
        <ScrollPre>{curl}</ScrollPre>
        <CopyButton text={curl} what="curl command" small />
      </div>
      <p className="field-hint">
        Point your provider's webhook settings at <code>{url}</code>. To receive events on your own
        machine, run <code>weir forward</code> with the CLI.
      </p>
    </div>
  );
}
