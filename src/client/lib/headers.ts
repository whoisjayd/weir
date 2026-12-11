import { MASKED_HEADER_NAMES } from "../../shared/constants";

const MASKED = new Set<string>(MASKED_HEADER_NAMES);

export const MASK_TEXT = "••••••••";

export function isMaskedHeader(name: string): boolean {
  return MASKED.has(name.toLowerCase());
}

export function sortedHeaders(headers: Record<string, string>): [string, string][] {
  return Object.entries(headers).sort(([a], [b]) => a.localeCompare(b));
}

export function headersAsText(headers: Record<string, string>): string {
  return sortedHeaders(headers)
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");
}
