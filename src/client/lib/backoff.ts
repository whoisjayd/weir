import { LIVE } from "../../shared/constants";

/**
 * Reconnect delay for the given attempt (0-based): exponential from minMs, capped at maxMs,
 * with up to 25% jitter added so many tabs do not reconnect in lockstep.
 */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const { minMs, maxMs } = LIVE.reconnect;
  const base = Math.min(maxMs, minMs * 2 ** Math.min(attempt, 20));
  return Math.min(maxMs, Math.round(base * (1 + 0.25 * random())));
}
