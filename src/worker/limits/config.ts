import { LIMITS } from "../../shared/constants";
import type { QuotaLimits } from "../../shared/contract";
import type { Env } from "../types";

export function parseClampedInt(
  raw: string | undefined,
  { default: defaultValue, min, max }: { default: number; min: number; max: number },
): number {
  if (!raw) return defaultValue;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed)) return defaultValue;
  return Math.min(max, Math.max(min, parsed));
}

export function getQuotaLimits(
  env: Pick<Env, "RETENTION_DAYS" | "MAX_EVENTS_PER_INBOX">,
): QuotaLimits {
  return {
    maxInboxes: LIMITS.maxInboxes,
    retentionDays: parseClampedInt(env.RETENTION_DAYS, LIMITS.retentionDays),
    maxEventsPerInbox: parseClampedInt(env.MAX_EVENTS_PER_INBOX, LIMITS.eventsPerInbox),
    maxBodyBytes: LIMITS.maxBodyBytes,
    maxCustomResponseBytes: LIMITS.customResponseMaxBytes,
    ingestRateLimitPerMin: LIMITS.ingestPerMinute,
    replayRateLimitPerMin: LIMITS.replayPerMinute,
  };
}
