import { LIMITS } from "../../shared/constants";
import { base64ToUint8Array, readStreamWithLimit } from "../ingest/ingest";

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

const textDecoder = new TextDecoder("utf-8", { fatal: false });

export function buildReplayHeaders(storedHeaders: Record<string, string>): Headers {
  const out = new Headers();
  for (const [rawKey, value] of Object.entries(storedHeaders)) {
    const key = rawKey.toLowerCase();
    if (
      HOP_BY_HOP_HEADERS.has(key) ||
      key.startsWith("cf-") ||
      key.startsWith("x-forwarded-") ||
      key === "x-real-ip" ||
      key.startsWith("x-weir-internal-")
    ) {
      continue;
    }
    try {
      out.set(key, value);
    } catch {
      // Ignore any invalid header names/values
    }
  }
  return out;
}

export async function readResponseSnippet(
  response: Response,
  maxBytes: number = LIMITS.replaySnippetBytes,
): Promise<string> {
  const { bytes, truncated } = await readStreamWithLimit(response.body, null, maxBytes, maxBytes);
  if (bytes.byteLength === 0) return "";
  const text = textDecoder.decode(bytes);
  return truncated ? `${text}\n...[truncated]` : text;
}

export interface ReplaySource {
  method: string;
  headers: string;
  body: string;
  body_encoding: string;
}

export interface ReplayOutcome {
  status: number | null;
  durationMs: number;
  responseSnippet: string;
  error: string | null;
}

/** Sends the stored event to `targetUrl`. Never follows redirects; failures are recorded, not thrown. */
export async function executeReplay(row: ReplaySource, targetUrl: string): Promise<ReplayOutcome> {
  let storedHeaders: Record<string, string> = {};
  try {
    storedHeaders = JSON.parse(row.headers) as Record<string, string>;
  } catch {
    storedHeaders = {};
  }

  const method = row.method.toUpperCase();
  let bodyInit: BodyInit | undefined;
  if (method !== "GET" && method !== "HEAD" && row.body.length > 0) {
    bodyInit = row.body_encoding === "base64" ? base64ToUint8Array(row.body) : row.body;
  }

  const startedAt = Date.now();
  let status: number | null = null;
  let responseSnippet = "";
  let error: string | null = null;
  try {
    const resp = await fetch(targetUrl, {
      method,
      headers: buildReplayHeaders(storedHeaders),
      body: bodyInit,
      redirect: "manual",
      signal: AbortSignal.timeout(LIMITS.replayTimeoutMs),
    });
    status = resp.status;
    responseSnippet = await readResponseSnippet(resp);
  } catch (err) {
    error =
      err instanceof Error && err.name === "TimeoutError"
        ? `Timed out after ${LIMITS.replayTimeoutMs} ms.`
        : err instanceof Error
          ? err.message.slice(0, LIMITS.errorTextMaxChars)
          : "Replay request failed.";
  }
  return { status, durationMs: Math.max(0, Date.now() - startedAt), responseSnippet, error };
}
