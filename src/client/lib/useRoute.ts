import { useMemo, useSyncExternalStore } from "react";
import { parseRoute, type Route, routePath } from "./route";

const listeners = new Set<() => void>();

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  window.addEventListener("popstate", callback);
  window.addEventListener("hashchange", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("popstate", callback);
    window.removeEventListener("hashchange", callback);
  };
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return useMemo(() => parseRoute(hash), [hash]);
}

const MARK = { weir: true };

/** Pushes a history entry (so browser Back works) or replaces the current one. */
export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  const url = routePath(route);
  if (options.replace) window.history.replaceState(MARK, "", url);
  else window.history.pushState(MARK, "", url);
  for (const listener of listeners) listener();
}

/** Goes back when the previous entry is ours; otherwise jumps to the fallback route. */
export function goBack(fallback: Route): void {
  if ((window.history.state as typeof MARK | null)?.weir) window.history.back();
  else navigate(fallback, { replace: true });
}
