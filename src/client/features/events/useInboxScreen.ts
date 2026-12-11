import { useEffect, useMemo, useRef, useState } from "react";
import { filterEvents, methodsIn, NO_FILTER, neighbourId } from "../../lib/events";
import { useMedia } from "../../lib/useMedia";
import { goBack, navigate } from "../../lib/useRoute";
import { useToast } from "../../ui/Toast";
import { useAuth } from "../auth/AuthContext";
import { useLiveFeed } from "../live/useLiveFeed";
import { useShortcuts } from "../shortcuts/useShortcuts";
import type { DetailTab } from "./EventDetail";
import { useAnnouncer } from "./useAnnouncer";
import { useCurlCopy } from "./useCurlCopy";
import { useEventDetail } from "./useEventDetail";
import { useEvents } from "./useEvents";
import { useTabTitle } from "./useTabTitle";

/** Everything the inbox screen needs: events, live feed, selection, shortcuts and announcements. */
export function useInboxScreen(inboxId: string, eventId: string | undefined, inboxName: string) {
  const { api, token, signOut } = useAuth();
  const { notify } = useToast();
  const wide = useMedia("(min-width: 640px)");
  const store = useEvents(api, inboxId);
  const [filter, setFilter] = useState(NO_FILTER);
  const [tab, setTab] = useState<DetailTab>("body");
  const [focusReplay, setFocusReplay] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const filterInput = useRef<HTMLInputElement>(null);
  const announcer = useAnnouncer();
  const tabTitle = useTabTitle(`${inboxName} - Weir`);
  const detail = useEventDetail(api, inboxId, eventId);

  const filtered = useMemo(() => filterEvents(store.events, filter), [store.events, filter]);
  const methods = useMemo(() => methodsIn(store.events), [store.events]);
  const select = (id: string | undefined) => {
    if (id) navigate({ name: "inbox", inboxId, eventId: id }, { replace: wide });
  };
  const move = (step: 1 | -1) => select(neighbourId(filtered, eventId, step));
  const detailEvent = detail.state.phase === "ready" ? detail.state.detail.event : undefined;
  const copyCurl = useCurlCopy(detailEvent, inboxId);
  const showReplay = () => {
    setTab("replay");
    setFocusReplay((n) => n + 1);
  };

  const live = useLiveFeed(inboxId, token, {
    onReady: store.refetchNewest,
    onEvent: (event) => {
      if (!store.addLive(event)) return;
      announcer.announce(event);
      tabTitle.bump();
    },
    onCleared: () => {
      store.clearLocal();
      navigate({ name: "inbox", inboxId }, { replace: true });
      notify("All events in this inbox were cleared.");
    },
    onUnauthorized: () => signOut("Your session ended. Sign in again."),
    onDeleted: () => {
      notify("This inbox was deleted, so it was removed from your list.", "danger");
      navigate({ name: "inboxes" }, { replace: true });
    },
  });

  useAutoSelect(wide, eventId, filtered[0]?.id, store.phase === "ready", select);
  useShortcuts({
    j: () => move(1),
    k: () => move(-1),
    c: copyCurl,
    r: showReplay,
    "/": () => filterInput.current?.focus(),
    "?": () => setShortcutsOpen(true),
  });

  return {
    api,
    wide,
    store,
    filter,
    setFilter,
    filtered,
    methods,
    tab,
    setTab,
    focusReplay,
    shortcutsOpen,
    setShortcutsOpen,
    filterInput,
    announcement: announcer.message,
    detail,
    live,
    copyCurl,
    select,
    move,
    back: () => goBack({ name: "inbox", inboxId }),
  };
}

/** On wide screens, open the newest event when nothing is selected. Never on mobile. */
function useAutoSelect(
  wide: boolean,
  eventId: string | undefined,
  firstId: string | undefined,
  ready: boolean,
  select: (id: string | undefined) => void,
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: select changes identity every render
  useEffect(() => {
    if (wide && ready && !eventId && firstId) select(firstId);
  }, [wide, ready, eventId, firstId]);
}

export type InboxScreen = ReturnType<typeof useInboxScreen>;
