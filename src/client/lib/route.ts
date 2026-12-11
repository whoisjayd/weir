export type Route = { name: "inboxes" } | { name: "inbox"; inboxId: string; eventId?: string };

/** Hash routes: "#/", "#/inbox/:id", "#/inbox/:id/event/:eid". */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeSegment);
  if (parts[0] !== "inbox" || !parts[1]) return { name: "inboxes" };
  if (parts[2] === "event" && parts[3])
    return { name: "inbox", inboxId: parts[1], eventId: parts[3] };
  return { name: "inbox", inboxId: parts[1] };
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function routePath(route: Route): string {
  if (route.name === "inboxes") return "#/";
  const base = `#/inbox/${encodeURIComponent(route.inboxId)}`;
  return route.eventId ? `${base}/event/${encodeURIComponent(route.eventId)}` : base;
}
