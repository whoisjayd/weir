import { createContext, useContext } from "react";
import type { QuotaLimits } from "../../../shared/contract";
import type { Api } from "../../lib/api";

export interface AuthValue {
  api: Api;
  token: string;
  limits: QuotaLimits;
  signOut(notice?: string): void;
}

export const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside an authenticated session");
  return value;
}
