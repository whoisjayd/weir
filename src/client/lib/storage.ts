import { STORAGE_KEYS } from "../../shared/constants";

export interface StoredToken {
  token: string;
  remembered: boolean;
}

function safe<T>(action: () => T, fallback: T): T {
  try {
    return action();
  } catch {
    return fallback;
  }
}

/** Reads the admin token. A session token wins over a remembered one. */
export function readToken(): StoredToken | null {
  const session = safe(() => sessionStorage.getItem(STORAGE_KEYS.token), null);
  if (session) return { token: session, remembered: false };
  const local = safe(() => localStorage.getItem(STORAGE_KEYS.token), null);
  return local ? { token: local, remembered: true } : null;
}

/** Stores the token in sessionStorage, or localStorage when the user opts in. Never in a URL. */
export function saveToken(token: string, remember: boolean): void {
  clearToken();
  const store = remember ? localStorage : sessionStorage;
  safe(() => store.setItem(STORAGE_KEYS.token, token), undefined);
}

export function clearToken(): void {
  safe(() => sessionStorage.removeItem(STORAGE_KEYS.token), undefined);
  safe(() => localStorage.removeItem(STORAGE_KEYS.token), undefined);
}
