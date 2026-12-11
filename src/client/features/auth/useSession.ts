import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HealthResponse, QuotaLimits } from "../../../shared/contract";
import { type Api, type ApiHooks, createApi, fetchHealth } from "../../lib/api";
import { describeError, isApiError } from "../../lib/errors";
import { clearToken, readToken, saveToken } from "../../lib/storage";

export type Session =
  | { phase: "checking" }
  | { phase: "unreachable"; message: string }
  | { phase: "quota"; resetAt: number | null }
  | { phase: "setup"; reason?: HealthResponse["reason"] }
  | { phase: "signin"; notice?: string }
  | { phase: "ready"; token: string; limits: QuotaLimits };

export interface QuotaNotice {
  resetAt: number | null;
}

const NO_HOOKS: ApiHooks = { onUnauthorized() {}, onQuota() {}, onSuccess() {} };

/** Decides between setup, sign-in and the app, and owns the token for the whole page. */
export function useSession() {
  const [session, setSession] = useState<Session>({ phase: "checking" });
  const [quota, setQuota] = useState<QuotaNotice | null>(null);

  const signOut = useCallback((notice?: string) => {
    clearToken();
    setQuota(null);
    setSession({ phase: "signin", notice });
  }, []);
  const signOutRef = useRef(signOut);
  signOutRef.current = signOut;

  const hooks = useMemo<ApiHooks>(
    () => ({
      onUnauthorized: () => signOutRef.current("Your token was rejected. Sign in again."),
      onQuota: (resetAt) => setQuota({ resetAt }),
      onSuccess: () => setQuota(null),
    }),
    [],
  );

  const check = useCallback(async () => {
    setSession({ phase: "checking" });
    setSession(await resolvePhase());
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const signIn = useCallback(async (token: string, remember: boolean) => {
    try {
      const { limits } = await createApi(token, NO_HOOKS).verify();
      saveToken(token, remember);
      setSession({ phase: "ready", token, limits });
      return null;
    } catch (error) {
      if (isApiError(error, "unauthorized")) {
        return "That token was not accepted. Use the ADMIN_TOKEN secret set on this Worker.";
      }
      return describeError(error);
    }
  }, []);

  const token = session.phase === "ready" ? session.token : null;
  const api = useMemo<Api | null>(() => (token ? createApi(token, hooks) : null), [token, hooks]);
  return { session, api, quota, signIn, signOut, recheck: check };
}

async function resolvePhase(): Promise<Session> {
  try {
    const health = await fetchHealth();
    if (health.setup === "setup_required") return { phase: "setup", reason: health.reason };
    const stored = readToken();
    if (!stored) return { phase: "signin" };
    const { limits } = await createApi(stored.token, NO_HOOKS).verify();
    return { phase: "ready", token: stored.token, limits };
  } catch (error) {
    if (isApiError(error, "unauthorized")) {
      clearToken();
      return { phase: "signin", notice: "Your saved token was rejected. Sign in again." };
    }
    if (isApiError(error, "quota")) return { phase: "quota", resetAt: error.resetAt ?? null };
    if (isApiError(error, "setup_required")) return { phase: "setup", reason: error.reason };
    return { phase: "unreachable", message: describeError(error) };
  }
}
