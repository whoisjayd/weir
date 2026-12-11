import { useMemo } from "react";
import { AppShell } from "./AppShell";
import { SetupRequired } from "./features/auth/SetupRequired";
import { SignIn } from "./features/auth/SignIn";
import { Unreachable } from "./features/auth/Unreachable";
import { useSession } from "./features/auth/useSession";
import { QuotaPage } from "./QuotaBanner";
import { SkeletonRows } from "./ui/StateMessage";
import { ToastProvider } from "./ui/Toast";

export function App() {
  return (
    <ToastProvider>
      <Gate />
    </ToastProvider>
  );
}

function Gate() {
  const { session, api, quota, signIn, signOut, recheck } = useSession();
  const auth = useMemo(
    () =>
      session.phase === "ready" && api
        ? { api, token: session.token, limits: session.limits, signOut }
        : null,
    [session, api, signOut],
  );

  if (session.phase === "checking") return <SkeletonRows count={3} />;
  if (session.phase === "unreachable")
    return <Unreachable message={session.message} onRetry={recheck} />;
  if (session.phase === "quota") return <QuotaPage resetAt={session.resetAt} />;
  if (session.phase === "setup")
    return <SetupRequired reason={session.reason} onRecheck={recheck} />;
  if (session.phase === "signin" || !auth)
    return (
      <SignIn notice={session.phase === "signin" ? session.notice : undefined} onSubmit={signIn} />
    );
  return <AppShell auth={auth} quota={quota} />;
}
