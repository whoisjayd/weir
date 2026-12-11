import { useState } from "react";
import { MASK_TEXT } from "../../lib/headers";
import { Button } from "../../ui/Button";
import { CopyButton } from "../../ui/CopyButton";

export interface KvRow {
  name: string;
  value: string;
  masked?: boolean;
}

interface KeyValueTableProps {
  rows: KvRow[];
  caption: string;
  revealAll?: boolean;
}

export function KeyValueTable({ rows, caption, revealAll }: KeyValueTableProps) {
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(new Set());
  const toggle = (index: number) => {
    const next = new Set(revealed);
    if (!next.delete(index)) next.add(index);
    setRevealed(next);
  };

  return (
    <table className="kv">
      <caption className="sr-only">{caption}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Value</th>
          <th scope="col">Actions</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const hidden = row.masked && !revealAll && !revealed.has(index);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: duplicate keys are legal in headers and queries
            <tr key={`${row.name}-${index}`}>
              <th scope="row" className="kv-name mono">
                {row.name}
              </th>
              <td className="kv-value mono">
                {hidden ? MASK_TEXT : row.value || <span className="kv-empty">(empty)</span>}
              </td>
              <td className="kv-actions">
                {row.masked && !revealAll && (
                  <Button
                    small
                    variant="quiet"
                    icon={hidden ? "eye" : "eyeOff"}
                    iconOnly={`${hidden ? "Reveal" : "Hide"} value of ${row.name}`}
                    aria-pressed={!hidden}
                    onClick={() => toggle(index)}
                  />
                )}
                <CopyButton small text={row.value} what={`value of ${row.name}`} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
