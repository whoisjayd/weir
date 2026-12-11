import { LIMITS } from "../../shared/constants";
import type { InboxResponseConfig } from "../../shared/contract";
import { WeirError } from "../errors";

export const DEFAULT_RESPONSE: InboxResponseConfig = {
  status: 200,
  contentType: "application/json; charset=utf-8",
  body: null,
};

const TOKEN = "[!#$%&'*+.^_`|~0-9A-Za-z-]+";
const MEDIA_TYPE = new RegExp(
  `^${TOKEN}/${TOKEN}(?:\\s*;\\s*${TOKEN}=(?:${TOKEN}|"[^"\\\\\\x00-\\x1f]*"))*$`,
);
// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
const CONTROL_CHARS = /[\x00-\x1f\x7f]/;
const encoder = new TextEncoder();

export function isValidStatus(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= LIMITS.customResponseStatusMin &&
    value <= LIMITS.customResponseStatusMax
  );
}

export function isValidContentType(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= LIMITS.contentTypeMaxChars &&
    !CONTROL_CHARS.test(value) &&
    MEDIA_TYPE.test(value)
  );
}

export function isValidBody(value: unknown): value is string {
  return (
    typeof value === "string" && encoder.encode(value).byteLength <= LIMITS.customResponseMaxBytes
  );
}

/** Applies a PATCH to the current config; omitted fields are kept, `body: null` restores the ack. */
export function applyResponseUpdate(
  current: InboxResponseConfig,
  input: Record<string, unknown>,
): InboxResponseConfig {
  const next = { ...current };
  if (input.status !== undefined) {
    if (!isValidStatus(input.status)) {
      throw new WeirError(
        "invalid_request",
        `status must be an integer from ${LIMITS.customResponseStatusMin} to ${LIMITS.customResponseStatusMax}.`,
      );
    }
    next.status = input.status;
  }
  if (input.contentType !== undefined) {
    const trimmed = typeof input.contentType === "string" ? input.contentType.trim() : null;
    if (!isValidContentType(trimmed)) {
      throw new WeirError("invalid_request", "contentType must be a valid media type.");
    }
    next.contentType = trimmed;
  }
  if (input.body !== undefined) {
    if (input.body !== null && !isValidBody(input.body)) {
      throw new WeirError(
        "invalid_request",
        `body must be a string of at most ${LIMITS.customResponseMaxBytes} bytes, or null.`,
      );
    }
    next.body = input.body;
  }
  return next;
}

/** Settings may predate a validation rule; anything invalid falls back to the default. */
export function sanitizeStoredResponse(raw: {
  status: number;
  contentType: string | undefined;
  body: string | undefined;
}): InboxResponseConfig {
  return {
    status: isValidStatus(raw.status) ? raw.status : DEFAULT_RESPONSE.status,
    contentType: isValidContentType(raw.contentType)
      ? raw.contentType
      : DEFAULT_RESPONSE.contentType,
    body: isValidBody(raw.body) ? raw.body : null,
  };
}
