import { LIMITS } from "../../shared/constants";

const textDecoder = new TextDecoder("utf-8", { fatal: false });

export function sanitizeIngestHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, rawKey) => {
    const key = rawKey.toLowerCase();
    if (
      key.startsWith("cf-") ||
      key.startsWith("x-forwarded-") ||
      key === "x-real-ip" ||
      key.startsWith("x-weir-internal-")
    ) {
      return;
    }
    result[key] = value;
  });
  return result;
}

export function isTextLikeContentType(contentType: string | null): boolean {
  if (!contentType) return true;
  const mediaType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!mediaType) return true;
  if (mediaType.startsWith("text/")) return true;
  if (mediaType === "application/json" || mediaType.endsWith("+json")) return true;
  if (mediaType === "application/xml" || mediaType.endsWith("+xml")) return true;
  if (mediaType === "application/x-www-form-urlencoded") return true;
  if (mediaType === "application/javascript" || mediaType === "application/ecmascript") return true;
  return false;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export interface StreamReadResult {
  bytes: Uint8Array;
  originalSize: number;
  truncated: boolean;
}

export async function readStreamWithLimit(
  stream: ReadableStream<Uint8Array> | null,
  declaredContentLengthHeader: string | null,
  maxBytes: number = LIMITS.maxBodyBytes,
  /** Past this many bytes the rest is not read, which bounds CPU for endless or huge chunked streams. */
  countLimit: number = maxBytes * 32,
): Promise<StreamReadResult> {
  let declaredLength: number | null = null;
  if (declaredContentLengthHeader !== null) {
    const trimmed = declaredContentLengthHeader.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isSafeInteger(parsed) && parsed >= 0) {
        declaredLength = parsed;
      }
    }
  }

  if (!stream) {
    return {
      bytes: new Uint8Array(0),
      originalSize: declaredLength ?? 0,
      truncated: false,
    };
  }

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let collected = 0;
  let bytesSeen = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      bytesSeen += value.byteLength;
      if (collected < maxBytes) {
        const remaining = maxBytes - collected;
        if (value.byteLength <= remaining) {
          chunks.push(value);
          collected += value.byteLength;
        } else {
          chunks.push(value.subarray(0, remaining));
          collected += remaining;
          truncated = true;
        }
      } else {
        truncated = true;
      }
      if (truncated && (declaredLength !== null || bytesSeen >= countLimit)) {
        await reader.cancel();
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(collected);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const originalSize = declaredLength !== null ? Math.max(declaredLength, bytesSeen) : bytesSeen;

  return {
    bytes: combined,
    originalSize,
    truncated,
  };
}

export function encodeStoredBody(
  bytes: Uint8Array,
  contentType: string | null,
): { body: string; bodyEncoding: "text" | "base64" } {
  if (bytes.byteLength === 0) {
    return { body: "", bodyEncoding: "text" };
  }
  if (isTextLikeContentType(contentType)) {
    return {
      body: textDecoder.decode(bytes),
      bodyEncoding: "text",
    };
  }
  return {
    body: uint8ArrayToBase64(bytes),
    bodyEncoding: "base64",
  };
}

export function toBase64Url(bytes: Uint8Array): string {
  return uint8ArrayToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
