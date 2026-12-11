import { type FormEvent, useState } from "react";
import { Banner } from "../../ui/Banner";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import "./auth.css";

interface SignInProps {
  notice?: string;
  onSubmit(token: string, remember: boolean): Promise<string | null>;
}

export function SignIn({ notice, onSubmit }: SignInProps) {
  const [token, setToken] = useState("");
  const [remember, setRemember] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (token.trim() === "") {
      setError("Enter your admin token.");
      return;
    }
    setBusy(true);
    setError(await onSubmit(token.trim(), remember));
    setBusy(false);
  };

  return (
    <main className="auth-page">
      <form className="auth-form" onSubmit={submit} noValidate>
        <h1>Sign in to Weir</h1>
        <p className="auth-lead">
          Enter the <code>ADMIN_TOKEN</code> secret for this Worker. It stays in this browser and is
          sent only to this server.
        </p>
        {notice && <Banner tone="warning" title={notice} />}
        <div className="auth-token">
          <TextField
            label="Admin token"
            type={reveal ? "text" : "password"}
            name="token"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            error={error}
            autoComplete="current-password"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
          />
          <Button
            variant="quiet"
            icon={reveal ? "eyeOff" : "eye"}
            iconOnly={reveal ? "Hide token" : "Show token"}
            aria-pressed={reveal}
            onClick={() => setReveal(!reveal)}
          />
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span>
            Remember on this device
            <span className="field-hint auth-block">
              Keeps the token in local storage. Leave this off on a shared computer; the token is
              then cleared when you close the tab.
            </span>
          </span>
        </label>
        <Button type="submit" variant="primary" loading={busy}>
          Sign in
        </Button>
        <details className="auth-help">
          <summary>
            <Icon name="down" />
            Lost the token?
          </summary>
          <p>
            Set a new one with <code>npx wrangler secret put ADMIN_TOKEN</code> and redeploy.
            Changing it invalidates existing inbox URLs.
          </p>
        </details>
      </form>
    </main>
  );
}
