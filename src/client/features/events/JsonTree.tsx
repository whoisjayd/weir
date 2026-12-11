const OPEN_DEPTH = 2;
const MAX_CHILDREN = 200;

function Primitive({ value }: { value: unknown }) {
  if (typeof value === "string") return <span className="j-str">{JSON.stringify(value)}</span>;
  if (value === null) return <span className="j-null">null</span>;
  return <span className={typeof value === "number" ? "j-num" : "j-bool"}>{String(value)}</span>;
}

function isContainer(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

interface NodeProps {
  name?: string;
  value: unknown;
  depth: number;
}

function Node({ name, value, depth }: NodeProps) {
  const label = name === undefined ? null : <span className="j-key">{name}: </span>;
  if (!isContainer(value)) {
    return (
      <div className="j-leaf">
        {label}
        <Primitive value={value} />
      </div>
    );
  }
  const isArray = Array.isArray(value);
  const entries = Object.entries(value);
  const shown = entries.slice(0, MAX_CHILDREN);
  return (
    <details className="j-node" open={depth < OPEN_DEPTH}>
      <summary>
        {label}
        <span className="j-summary">{isArray ? `[${entries.length}]` : `{${entries.length}}`}</span>
      </summary>
      <div className="j-children">
        {shown.map(([key, child]) => (
          <Node key={key} name={isArray ? `[${key}]` : key} value={child} depth={depth + 1} />
        ))}
        {entries.length > shown.length && (
          <div className="j-leaf j-more">
            {entries.length - shown.length} more entries not shown. Use the Raw view to read them.
          </div>
        )}
      </div>
    </details>
  );
}

/** Collapsible JSON view built from <details>, so keyboard and screen reader support is native. */
export function JsonTree({ value }: { value: unknown }) {
  return (
    <div className="json-tree mono">
      <Node value={value} depth={0} />
    </div>
  );
}
