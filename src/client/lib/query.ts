export interface QueryPair {
  key: string;
  value: string;
}

/** Parses a raw query string (with or without the leading "?") keeping duplicates and order. */
export function parseQuery(raw: string): QueryPair[] {
  const trimmed = raw.startsWith("?") ? raw.slice(1) : raw;
  if (trimmed === "") return [];
  return [...new URLSearchParams(trimmed).entries()].map(([key, value]) => ({ key, value }));
}

export function normalizeQuery(raw: string): string {
  if (raw === "" || raw === "?") return "";
  return raw.startsWith("?") ? raw : `?${raw}`;
}
