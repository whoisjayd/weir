import { ADMIN_TOKEN } from "../../../shared/constants";
import type { HealthResponse } from "../../../shared/contract";
import { Button } from "../../ui/Button";
import { CopyButton } from "../../ui/CopyButton";
import { ScrollPre } from "../../ui/ScrollPre";
import "./auth.css";

const REASONS: Record<NonNullable<HealthResponse["reason"]>, string> = {
  missing: "ADMIN_TOKEN is not set on this Worker.",
  too_short: `ADMIN_TOKEN is shorter than ${ADMIN_TOKEN.minLength} characters.`,
  placeholder: "ADMIN_TOKEN still has the example placeholder value.",
};

const STEPS = [
  { text: "Generate a random token.", command: "openssl rand -hex 24" },
  { text: "Store it as a secret on the Worker.", command: "npx wrangler secret put ADMIN_TOKEN" },
  { text: "Redeploy so the Worker picks it up.", command: "npm run deploy" },
];

interface SetupRequiredProps {
  reason?: HealthResponse["reason"];
  onRecheck(): void;
}

export function SetupRequired({ reason, onRecheck }: SetupRequiredProps) {
  return (
    <main className="auth-page">
      <div className="auth-form auth-wide">
        <h1>Set an admin token to finish setup</h1>
        <p className="auth-lead">
          Weir is running but cannot accept sign-ins yet.{" "}
          {reason ? <strong>{REASONS[reason]}</strong> : null} The token must be at least{" "}
          {ADMIN_TOKEN.minLength} characters.
        </p>
        <ol className="setup-steps">
          {STEPS.map((step) => (
            <li key={step.command}>
              <p>{step.text}</p>
              <div className="codeblock">
                <ScrollPre>{step.command}</ScrollPre>
                <CopyButton text={step.command} what="command" small />
              </div>
            </li>
          ))}
        </ol>
        <p className="auth-lead">
          You can also add it in the Cloudflare dashboard under Workers &amp; Pages, then Settings,
          then Variables and secrets. Use the secret type, not a plain variable.
        </p>
        <div>
          <Button variant="primary" onClick={onRecheck}>
            Check again
          </Button>
        </div>
      </div>
    </main>
  );
}
