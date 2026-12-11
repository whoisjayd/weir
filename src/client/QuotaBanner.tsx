import { DAY_MS } from "../shared/constants";
import type { QuotaNotice } from "./features/auth/useSession";
import { formatCountdown, formatLocalDateTime } from "./lib/format";
import { useNow } from "./lib/useNow";
import { Banner } from "./ui/Banner";
import { Button } from "./ui/Button";

function nextUtcMidnight(now: number): number {
  return (Math.floor(now / DAY_MS) + 1) * DAY_MS;
}

export function QuotaBanner({ quota }: { quota: QuotaNotice }) {
  const now = useNow(30_000);
  const resetAt = quota.resetAt ?? nextUtcMidnight(now);
  const remaining = resetAt - now;
  return (
    <Banner
      tone="warning"
      title="Cloudflare's free plan daily limit was reached"
      actions={
        <Button small onClick={() => window.location.reload()}>
          Check again
        </Button>
      }
    >
      Weir is paused until {formatLocalDateTime(resetAt)}
      {remaining > 0 ? ` (in ${formatCountdown(remaining)})` : ""}, when Cloudflare resets the limit
      at 00:00 UTC. Nothing is billed. Weir resumes on its own after the reset.
    </Banner>
  );
}

/** Shown instead of the sign-in flow when the quota is hit before the session could be checked. */
export function QuotaPage({ resetAt }: { resetAt: number | null }) {
  return (
    <main className="auth-page">
      <div className="auth-form auth-wide">
        <h1>Weir is paused for today</h1>
        <QuotaBanner quota={{ resetAt }} />
      </div>
    </main>
  );
}
