import { LIMITS } from "../../shared/constants";

export interface ResponseDraft {
  status: string;
  contentType: string;
  body: string;
  useDefault: boolean;
}

export interface ResponseErrors {
  status?: string;
  contentType?: string;
  body?: string;
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Live validation for the custom response form, mirroring the server limits. */
export function validateResponse(draft: ResponseDraft): ResponseErrors {
  const errors: ResponseErrors = {};
  const { customResponseStatusMin: min, customResponseStatusMax: max } = LIMITS;
  const status = Number(draft.status);
  if (draft.status.trim() === "" || !Number.isInteger(status) || status < min || status > max) {
    errors.status = `Enter a whole number from ${min} to ${max}.`;
  }
  const type = draft.contentType.trim();
  if (!/^[\w!#$&^.+-]+\/[\w!#$&^.+-]+(\s*;.*)?$/.test(type) || /[\r\n]/.test(type)) {
    errors.contentType = "Use a media type such as application/json or text/plain.";
  }
  if (!draft.useDefault) {
    const size = byteLength(draft.body);
    if (size > LIMITS.customResponseMaxBytes) {
      errors.body = `Body is ${size} bytes. The limit is ${LIMITS.customResponseMaxBytes} bytes.`;
    }
  }
  return errors;
}

export function hasErrors(errors: ResponseErrors): boolean {
  return Object.keys(errors).length > 0;
}
