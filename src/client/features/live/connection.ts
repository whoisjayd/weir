import { LIVE, ROUTES } from "../../../shared/constants";
import type {
  LiveClientMessage,
  LiveServerMessage,
  WebhookEventSummary,
} from "../../../shared/contract";
import { reconnectDelay } from "../../lib/backoff";

export type LiveStatus =
  | { kind: "connecting" }
  | { kind: "live" }
  | { kind: "reconnecting"; retryAt: number }
  | { kind: "offline" }
  | { kind: "failed"; message: string };

export interface LiveHandlers {
  onStatus(status: LiveStatus): void;
  onReady(): void;
  onEvent(event: WebhookEventSummary): void;
  onCleared(): void;
  onUnauthorized(): void;
  onDeleted(): void;
}

function liveUrl(inboxId: string): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}${ROUTES.wsPrefix}/${encodeURIComponent(inboxId)}`;
}

function parseMessage(data: unknown): LiveServerMessage | null {
  if (typeof data !== "string" || data === LIVE.pongMessage) return null;
  try {
    const message = JSON.parse(data) as LiveServerMessage;
    return typeof message?.type === "string" ? message : null;
  } catch {
    return null;
  }
}

/** One WebSocket per inbox with auth handshake, backoff reconnect, heartbeat and online/offline. */
export class LiveConnection {
  private socket: WebSocket | null = null;
  private attempt = 0;
  private timer: number | undefined;
  private heartbeat: number | undefined;
  private lastSeen = 0;
  private stopped = false;

  constructor(
    private readonly inboxId: string,
    private readonly token: string,
    private readonly handlers: LiveHandlers,
  ) {}

  start(): void {
    window.addEventListener("online", this.retryNow);
    window.addEventListener("offline", this.goOffline);
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener("online", this.retryNow);
    window.removeEventListener("offline", this.goOffline);
    window.clearTimeout(this.timer);
    window.clearInterval(this.heartbeat);
    this.detach();
  }

  readonly retryNow = (): void => {
    if (this.stopped) return;
    window.clearTimeout(this.timer);
    this.attempt = 0;
    this.detach();
    this.connect();
  };

  private readonly goOffline = (): void => {
    window.clearTimeout(this.timer);
    this.detach();
    this.handlers.onStatus({ kind: "offline" });
  };

  private connect(): void {
    if (!navigator.onLine) {
      this.handlers.onStatus({ kind: "offline" });
      return;
    }
    this.handlers.onStatus({ kind: "connecting" });
    const socket = new WebSocket(liveUrl(this.inboxId));
    this.socket = socket;
    this.lastSeen = Date.now();
    socket.onopen = () => {
      const auth: LiveClientMessage = { type: "auth", token: this.token };
      socket.send(JSON.stringify(auth));
      this.startHeartbeat();
    };
    socket.onmessage = (event) => this.receive(event.data);
    socket.onclose = (event) => this.closed(event.code);
  }

  private receive(data: unknown): void {
    this.lastSeen = Date.now();
    const message = parseMessage(data);
    if (!message) return;
    if (message.type === "ready") {
      this.attempt = 0;
      this.handlers.onStatus({ kind: "live" });
      this.handlers.onReady();
    } else if (message.type === "event") this.handlers.onEvent(message.event);
    else if (message.type === "cleared") this.handlers.onCleared();
  }

  private closed(code: number): void {
    this.detach();
    if (this.stopped) return;
    const { unauthorized, deleted, badRequest } = LIVE.closeCode;
    if (code === unauthorized) {
      this.handlers.onUnauthorized();
      return;
    }
    if (code === deleted) {
      this.handlers.onDeleted();
      return;
    }
    if (code === badRequest) {
      this.handlers.onStatus({
        kind: "failed",
        message: "The live feed rejected the connection. Reload the page.",
      });
      return;
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (!navigator.onLine) {
      this.handlers.onStatus({ kind: "offline" });
      return;
    }
    const delay = reconnectDelay(this.attempt);
    this.attempt += 1;
    this.handlers.onStatus({ kind: "reconnecting", retryAt: Date.now() + delay });
    this.timer = window.setTimeout(() => this.connect(), delay);
  }

  private startHeartbeat(): void {
    window.clearInterval(this.heartbeat);
    this.heartbeat = window.setInterval(() => {
      if (Date.now() - this.lastSeen > LIVE.deadAfterMs) this.closed(0);
      else if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(LIVE.pingMessage);
    }, LIVE.pingIntervalMs);
  }

  private detach(): void {
    window.clearInterval(this.heartbeat);
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = null;
    if (socket.readyState <= WebSocket.OPEN) socket.close();
  }
}
