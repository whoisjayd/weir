import { ADMIN_TOKEN } from "../../shared/constants";
import type { SetupRequiredError } from "../../shared/contract";
import type { Env } from "../types";

export type SetupCheckResult =
  | { ok: true; token: string }
  | { ok: false; reason: SetupRequiredError["reason"] };

const encoder = new TextEncoder();

export function checkSetupStatus(env: Pick<Env, "ADMIN_TOKEN">): SetupCheckResult {
  const raw = env.ADMIN_TOKEN;
  if (!raw || raw.trim().length === 0) {
    return { ok: false, reason: "missing" };
  }
  const trimmed = raw.trim();
  if (trimmed === ADMIN_TOKEN.placeholder) {
    return { ok: false, reason: "placeholder" };
  }
  if (trimmed.length < ADMIN_TOKEN.minLength) {
    return { ok: false, reason: "too_short" };
  }
  return { ok: true, token: trimmed };
}

/**
 * Constant-time string equality via SHA-256 digests so lengths are never leaked.
 */
export async function timingSafeEqualStr(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i]! ^ bytesB[i]!;
  }
  return diff === 0;
}

export async function verifyBearerToken(request: Request, adminToken: string): Promise<boolean> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader) return false;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match?.[1]) return false;
  return timingSafeEqualStr(match[1].trim(), adminToken);
}
