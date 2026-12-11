import { useState } from "react";
import { AuthContext, type AuthValue } from "./features/auth/AuthContext";
import type { QuotaNotice } from "./features/auth/useSession";
import { InboxView } from "./features/events/InboxView";
import { InboxesPage } from "./features/inboxes/InboxesPage";
import { ShortcutsButton, ShortcutsDialog } from "./features/shortcuts/ShortcutsDialog";
import { useRoute } from "./lib/useRoute";
import { QuotaBanner } from "./QuotaBanner";
import { Button } from "./ui/Button";
import "./app.css";

interface AppShellProps {
  auth: AuthValue;
  quota: QuotaNotice | null;
}

export function AppShell({ auth, quota }: AppShellProps) {
  const route = useRoute();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  return (
    <AuthContext.Provider value={auth}>
      <div className="app">
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <header className="topbar">
          <a className="brand" href="#/" aria-label="Weir, all inboxes">
            <BrandMark />
            Weir
          </a>
          <div className="topbar-end">
            {route.name === "inboxes" && <ShortcutsButton onOpen={() => setShortcutsOpen(true)} />}
            <Button variant="quiet" icon="signout" onClick={() => auth.signOut()}>
              Sign out
            </Button>
          </div>
        </header>
        {quota && <QuotaBanner quota={quota} />}
        <main className="app-main" id="main">
          {route.name === "inboxes" ? (
            <InboxesPage />
          ) : (
            <InboxView key={route.inboxId} inboxId={route.inboxId} eventId={route.eventId} />
          )}
        </main>
        <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      </div>
    </AuthContext.Provider>
  );
}

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path
        d="M4 9h24M4 16h16l4 7h4M4 23h8"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
