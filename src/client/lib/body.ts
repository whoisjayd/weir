import type { WebhookEvent } from "../../shared/contract";

export type DecodedBody =
  | { kind: "empty" }
  | { kind: "json"; value: unknown; text: string; bytes: Uint8Array }
  | { kind: "text"; text: string; bytes: Uint8Array }
  | { kind: "binary"; bytes: Uint8Array };

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function looksJson(contentType: string | null, text: string): boolean {
  if (contentType && /json/i.test(contentType)) return true;
  const start = text.trimStart()[0];
  return start === "{" || start === "[";
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** Past these, the collapsible tree would freeze the tab, so the body is shown as raw text. */
export const TREE_MAX_DEPTH = 48;
export const TREE_MAX_NODES = 5000;

/** Iterative walk (no recursion, so hostile nesting cannot overflow the stack). */
export function fitsTree(root: unknown): boolean {
  const stack: [unknown, number][] = [[root, 0]];
  let nodes = 0;
  while (stack.length > 0) {
    const [value, depth] = stack.pop() as [unknown, number];
    nodes += 1;
    if (nodes > TREE_MAX_NODES || depth > TREE_MAX_DEPTH) return false;
    if (typeof value === "object" && value !== null) {
      for (const child of Object.values(value)) stack.push([child, depth + 1]);
    }
  }
  return true;
}

/** Turns a stored event into something the Body tab can render. Exact bytes are preserved. */
export function decodeBody(event: Pick<WebhookEvent, "body" | "bodyEncoding" | "contentType">) {
  return decode(event.body, event.bodyEncoding, event.contentType);
}

function decode(
  body: string,
  encoding: "text" | "base64",
  contentType: string | null,
): DecodedBody {
  if (body === "") return { kind: "empty" };
  if (encoding === "base64") return { kind: "binary", bytes: base64ToBytes(body) };
  const bytes = new TextEncoder().encode(body);
  if (looksJson(contentType, body)) {
    const parsed = tryParse(body);
    if (
      parsed.ok &&
      typeof parsed.value === "object" &&
      parsed.value !== null &&
      fitsTree(parsed.value)
    ) {
      return { kind: "json", value: parsed.value, text: body, bytes };
    }
  }
  return { kind: "text", text: body, bytes };
}

export function bodyByteLength(decoded: DecodedBody): number {
  return decoded.kind === "empty" ? 0 : decoded.bytes.length;
}

export function bodyFilename(eventId: string, decoded: DecodedBody, contentType: string | null) {
  const type = (contentType ?? "").toLowerCase();
  let ext = "bin";
  if (decoded.kind === "json") ext = "json";
  else if (decoded.kind === "text") ext = type.includes("xml") ? "xml" : "txt";
  return `weir-${eventId}.${ext}`;
}
