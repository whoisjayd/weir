import { DAY_MS } from "../../shared/constants";

/**
 * Exact phrases Cloudflare uses when the Free plan runs out (daily request, duration and
 * Durable Object row budgets, or the account storage cap). Anything else is a real bug and
 * must not be reported as "quota".
 */
const QUOTA_PATTERNS = [
  /exceeded allowed .{0,60}free tier/i,
  /exceeded .{0,40}free tier/i,
  /sqlite_full/i,
  /database or disk is full/i,
];

function messagesOf(err: unknown): string[] {
  const out: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current !== undefined && current !== null; depth++) {
    if (current instanceof Error) {
      out.push(current.message);
      current = current.cause;
    } else {
      out.push(String(current));
      break;
    }
  }
  return out;
}

export function isQuotaError(err: unknown): boolean {
  return messagesOf(err).some((m) => QUOTA_PATTERNS.some((p) => p.test(m)));
}

/** Next 00:00 UTC strictly after `now`, when the Free plan daily budgets reset. */
export function nextQuotaReset(now: number = Date.now()): { resetAt: number; retryAfter: number } {
  const resetAt = (Math.floor(now / DAY_MS) + 1) * DAY_MS;
  return { resetAt, retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)) };
}
