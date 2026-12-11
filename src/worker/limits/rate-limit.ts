import { LIMITS } from "../../shared/constants";
/**
 * Fixed one-minute windows held in memory by each inbox. They are deliberately not persisted:
 * a stored counter would cost a row written per request, which is the scarce Free plan budget.
 * The trade-off is that a window resets when the Durable Object is evicted, so the limit is a
 * guard against runaway senders, not an exact quota.
 */
export interface RateLimitWindow {
  windowStartMs: number;
  count: number;
}

export function checkFixedWindowRateLimit(
  window: RateLimitWindow,
  limitPerMin: number,
  nowMs: number = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  if (nowMs - window.windowStartMs >= LIMITS.rateWindowMs) {
    window.windowStartMs = nowMs;
    window.count = 1;
    return { allowed: true, retryAfterSec: 0 };
  }
  if (window.count >= limitPerMin) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((window.windowStartMs + LIMITS.rateWindowMs - nowMs) / 1000),
    );
    return { allowed: false, retryAfterSec };
  }
  window.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}
