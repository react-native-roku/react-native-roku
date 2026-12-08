import { degraded } from "../host/degrade";
import { URL } from "./vendor/portableURL.mjs";
import { PortableDOMException } from "./webRuntime";

type SocketEventType = "error" | "close";
type SocketEvent = {
  readonly type: SocketEventType;
  readonly target: UnavailableWebSocket;
  readonly currentTarget: UnavailableWebSocket;
};
type SocketCloseEvent = SocketEvent & {
  readonly code: 1006;
  readonly reason: "";
  readonly wasClean: false;
};
type SocketListener = ((event: SocketEvent) => void) | { handleEvent(event: SocketEvent): void };

/** An unavailable transport behaves like a failed connection. */
export class UnavailableWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly CONNECTING = UnavailableWebSocket.CONNECTING;
  readonly OPEN = UnavailableWebSocket.OPEN;
  readonly CLOSING = UnavailableWebSocket.CLOSING;
  readonly CLOSED = UnavailableWebSocket.CLOSED;
  readonly url: string;
  readonly bufferedAmount = 0;
  readonly protocol = "";
  readonly extensions = "";
  binaryType: BinaryType = "blob";
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: SocketEvent) => void) | null = null;
  onclose: ((event: SocketCloseEvent) => void) | null = null;
  private state: number = UnavailableWebSocket.CONNECTING;
  private readonly listeners = new Map<string, Set<SocketListener>>();

  constructor(value: string | URL) {
    const url = new URL(String(value));
    if (url.protocol === "https:") url.protocol = "wss:";
    if (url.protocol === "http:") url.protocol = "ws:";
    if ((url.protocol !== "wss:" && url.protocol !== "ws:") || url.href.includes("#"))
      throw new PortableDOMException("Invalid WebSocket URL", "SyntaxError");
    this.url = url.href;
    degraded("C22_WEBSOCKET", "Roku cannot open this WebSocket. The connection closes.");
    setTimeout(() => this.fail(), 0);
  }

  get readyState() {
    return this.state;
  }

  send() {
    if (this.state === this.CONNECTING)
      throw new PortableDOMException("The WebSocket is still connecting", "InvalidStateError");
  }

  close() {
    if (this.state === this.CONNECTING) this.state = this.CLOSING;
  }

  addEventListener(type: string, listener: SocketListener | null) {
    if ((type !== "error" && type !== "close") || !listener) return;
    let listeners = this.listeners.get(type);
    if (!listeners) this.listeners.set(type, (listeners = new Set()));
    listeners.add(listener);
  }

  removeEventListener(type: string, listener: SocketListener | null) {
    if (listener) this.listeners.get(type)?.delete(listener);
  }

  private dispatch(event: SocketEvent) {
    const listeners = this.listeners.get(event.type);
    if (!listeners) return;
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      if (typeof listener === "function") listener.call(this, event);
      else listener.handleEvent(event);
    }
  }

  private fail() {
    this.state = this.CLOSED;
    const error: SocketEvent = { type: "error", target: this, currentTarget: this };
    const close: SocketCloseEvent = {
      ...error,
      type: "close",
      code: 1006,
      reason: "",
      wasClean: false,
    };
    try {
      this.onerror?.(error);
      this.dispatch(error);
    } finally {
      this.onclose?.(close);
      this.dispatch(close);
    }
  }
}
