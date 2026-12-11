const KNOWN = new Set(["get", "post", "put", "patch", "delete"]);

/** Method is always shown as text; colour is only a secondary cue. */
export function MethodBadge({ method }: { method: string }) {
  const key = method.toLowerCase();
  return <span className={`badge badge-${KNOWN.has(key) ? key : "other"}`}>{method}</span>;
}
