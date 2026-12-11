import { createServer } from "node:http";
import { WebSocketServer } from "ws";

/**
 * Throwaway Weir stand-in: REST under /api plus the live feed at /ws/:id.
 * Tests configure `state` (token, inboxes, events) and inspect `requests` / `sockets`.
 */
export async function startMock(initial = {}) {
  const state = {
    token: "test-admin-token-0123456789",
    inboxes: [],
    events: {}, // inboxId -> full events, oldest first
    failWith: undefined, // { status, body, headers } served for every /api request
    limits: { maxInboxes: 20 },
    wsToken: undefined, // accepted on the socket instead of `token`
    wsClose: undefined, // close code to answer a valid auth with
    ...initial,
  };
  const requests = [];
  const sockets = [];
  const wsMessages = [];

  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://mock");
    requests.push({
      method: req.method,
      path: url.pathname,
      query: url.search,
      headers: req.headers,
    });
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    if (state.failWith) {
      const { status, body, headers } = state.failWith;
      return send(status, body, headers);
    }
    if (req.headers.authorization !== `Bearer ${state.token}`) {
      return send(401, { code: "unauthorized", message: "Invalid admin token." });
    }
    if (url.pathname === "/api/auth/verify") return send(200, { ok: true, limits: state.limits });
    if (url.pathname === "/api/inboxes") {
      return send(200, { inboxes: state.inboxes, limits: state.limits });
    }
    const list = url.pathname.match(/^\/api\/inboxes\/([^/]+)\/events$/);
    if (list) {
      const all = state.events[decodeURIComponent(list[1])];
      if (!all) return send(404, { code: "not_found", message: "Inbox not found." });
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const before = url.searchParams.get("before");
      const newestFirst = [...all].reverse();
      const start = before ? newestFirst.findIndex((e) => e.id === before) + 1 : 0;
      const page = newestFirst.slice(start, start + limit);
      const more = start + limit < newestFirst.length;
      const summaries = page.map(({ headers, body, bodyEncoding, ...summary }) => summary);
      return send(200, {
        events: summaries,
        nextCursor: more ? page[page.length - 1].id : null,
      });
    }
    const one = url.pathname.match(/^\/api\/inboxes\/([^/]+)\/events\/([^/]+)$/);
    if (one) {
      const all = state.events[decodeURIComponent(one[1])];
      const event = all?.find((e) => e.id === decodeURIComponent(one[2]));
      if (!event) return send(404, { code: "not_found", message: "Event not found." });
      return send(200, { event, replays: [] });
    }
    return send(404, { code: "not_found", message: "No such route." });
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const match = new URL(req.url, "http://mock").pathname.match(/^\/ws\/(.+)$/);
    if (!match) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      const record = { ws, inbox: decodeURIComponent(match[1]), authed: false };
      sockets.push(record);
      ws.on("message", (data) => {
        const text = data.toString();
        if (text === "ping") return ws.send("pong");
        const msg = JSON.parse(text);
        wsMessages.push(msg);
        if (!record.authed) {
          if (msg.type !== "auth" || msg.token !== (state.wsToken ?? state.token)) {
            return ws.close(4401, "unauthorized");
          }
          if (state.wsClose) return ws.close(state.wsClose, "test");
          if (!state.events[record.inbox]) return ws.close(4410, "deleted");
          record.authed = true;
          ws.send(JSON.stringify({ type: "ready" }));
        }
      });
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  return {
    state,
    requests,
    sockets,
    wsMessages,
    url: `http://127.0.0.1:${port}`,
    /** Pushes a server message to every authenticated socket for the inbox. */
    broadcast(inbox, message) {
      for (const s of sockets) {
        if (s.inbox === inbox && s.authed && s.ws.readyState === 1)
          s.ws.send(JSON.stringify(message));
      }
    },
    /** Stores an event and pushes it to live sockets, like the worker does on ingest. */
    ingest(inbox, event) {
      state.events[inbox].push(event);
      this.broadcast(inbox, { type: "event", event: summaryOf(event) });
    },
    dropSockets() {
      for (const s of sockets) s.ws.terminate();
    },
    async close() {
      for (const s of sockets) s.ws.terminate();
      wss.close();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export function makeEvent(n, overrides = {}) {
  const id = `evt${String(n).padStart(4, "0")}`;
  return {
    id,
    arrivedAt: 1_700_000_000_000 + n * 1000,
    method: "POST",
    path: `/hook/${n}`,
    query: "",
    contentType: "application/json",
    originalSize: 12,
    truncated: false,
    headers: { "content-type": "application/json", "x-test": String(n) },
    body: `{"n":${n}}`,
    bodyEncoding: "text",
    ...overrides,
  };
}

export const summaryOf = ({ headers, body, bodyEncoding, ...summary }) => summary;
