import { useCallback, useEffect, useState } from "react";

const TITLE_FALLBACK = "Weir";

/** Sets document.title and counts events that arrive while the tab is hidden. */
export function useTabTitle(base: string) {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    document.title = unread > 0 ? `(${unread}) ${base}` : base;
  }, [base, unread]);

  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) setUnread(0);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      document.title = TITLE_FALLBACK;
    };
  }, []);

  const bump = useCallback(() => {
    if (document.hidden) setUnread((n) => n + 1);
  }, []);
  return { unread, bump };
}
