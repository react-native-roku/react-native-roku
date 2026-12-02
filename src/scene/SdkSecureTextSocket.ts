import { warnOnce } from "../host/degrade";
import { encodeUtf8 } from "../services/utf8";
import { RokuHostError, type SceneGraphPort, type SceneNodeRef } from "./sceneGraph.types";

export interface SecureTextSocket {
  /** Resolves after the native transport reports that the frame left its send queue. */
  send(text: string): Promise<void>;
  close(): Promise<void>;
}

export interface SecureTextSocketOptions {
  readonly url: string;
  readonly protocol: string;
  readonly signal?: AbortSignal;
  onMessage(text: string): void;
  onClose(): void;
}

export type ConnectSecureTextSocket = (
  options: SecureTextSocketOptions,
) => Promise<SecureTextSocket>;

type NativeEvent = { type: string; url?: string; protocol?: string; text?: string };

const error = (message: string) => new RokuHostError("C22_SECURE_SOCKET", message);
function cancellationReason(signal: AbortSignal | undefined): unknown {
  const reason = signal?.reason;
  return reason === undefined ? error("The socket was cancelled") : reason;
}

const maxSendBytes = 256 * 1024;
const maxReceiveBytes = 1024 * 1024;
// SDK-only applications do not install the React Native web globals.
const secureEndpoint =
  /^wss:\/\/(?:[A-Za-z0-9.-]+|\[[A-Fa-f0-9:.]+\])(?::[0-9]{1,5})?(\/[A-Za-z0-9._~!$&'()*+,;=:%@/-]*)?$/;

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

class NativeTextSocket implements SecureTextSocket {
  private readonly ready = deferred<SecureTextSocket>();
  private readonly terminal = deferred<void>();
  private readonly node: SceneNodeRef;
  private phase: "opening" | "open" | "closing" | "closed" = "opening";
  private timer?: ReturnType<typeof setTimeout>;
  private write?: ReturnType<typeof deferred<void>>;
  private unsubscribe?: () => void;
  private reachedOpen = false;

  constructor(
    private readonly scene: SceneGraphPort,
    taskType: string,
    private readonly url: string,
    private readonly options: SecureTextSocketOptions,
    private readonly retire: () => void,
  ) {
    this.node = scene.create(taskType);
  }

  start(): Promise<SecureTextSocket> {
    const { scene, node, options } = this;
    this.timer = setTimeout(
      () => this.disconnect(error("TLS or subprotocol negotiation timed out")),
      7000,
    );
    try {
      options.signal?.addEventListener("abort", this.abort, { once: true });
      scene.batch(() => {
        scene.insert(scene.root, node);
        this.unsubscribe = scene.subscribe(node, "event", this.receive);
        scene.set(
          node,
          "command",
          JSON.stringify({ type: "open", url: this.url, protocol: options.protocol }),
        );
        scene.set(node, "control", "RUN");
      });
      if (options.signal?.aborted) this.abort();
    } catch {
      this.finish(error("Unable to start native socket task"));
    }
    return this.ready.promise;
  }

  send(text: string): Promise<void> {
    if (this.phase !== "open") return Promise.reject(error("The socket is closed"));
    if (this.write)
      return Promise.reject(error("Wait for the previous frame to leave the send queue"));
    if (text.length > maxSendBytes || encodeUtf8(text).length > maxSendBytes)
      return Promise.reject(error("WebSocket message exceeds the send limit"));
    const write = (this.write = deferred<void>());
    this.timer = setTimeout(() => this.disconnect(error("Native send did not complete")), 5000);
    try {
      this.command({ type: "send", text });
    } catch {
      this.finish(error("Unable to dispatch native send"));
    }
    return write.promise;
  }

  close(): Promise<void> {
    this.disconnect(error("The socket was closed"));
    return this.terminal.promise;
  }

  private readonly abort = () => this.disconnect(cancellationReason(this.options.signal));

  private readonly receive = (value: unknown) => {
    if (this.phase === "closed" || typeof value !== "string" || value === "") return;
    if (value.length > maxReceiveBytes * 6) {
      this.disconnect(error("Oversized native socket event"));
      return;
    }
    let event: NativeEvent;
    try {
      event = JSON.parse(value);
    } catch {
      this.disconnect(error("Invalid native socket event"));
      return;
    }
    if (!event || typeof event.type !== "string") {
      this.disconnect(error("Invalid native socket event"));
      return;
    }
    if (event.type === "closed") {
      this.finish(error("The native socket closed"));
      return;
    }
    if (this.phase === "closing") return;
    if (event.type === "open" && this.phase === "opening") {
      if (event.url !== this.url || event.protocol !== this.options.protocol) {
        this.disconnect(error("The verified endpoint or negotiated subprotocol did not match"));
        return;
      }
      clearTimeout(this.timer);
      this.phase = "open";
      this.reachedOpen = true;
      this.ready.resolve(this);
      return;
    }
    if (this.phase !== "open") return;
    if (event.type === "sent" && this.write) {
      const write = this.write;
      clearTimeout(this.timer);
      this.write = undefined;
      try {
        this.scene.batch(() => this.scene.set(this.node, "command", ""));
        write.resolve(undefined);
      } catch {
        write.reject(error("Unable to retire native send data"));
        this.disconnect(error("Unable to retire native send data"));
      }
    } else if (event.type === "text") {
      if (
        typeof event.text !== "string" ||
        event.text.length > maxReceiveBytes ||
        encodeUtf8(event.text).length > maxReceiveBytes
      ) {
        this.disconnect(error("Invalid or oversized WebSocket message"));
        return;
      }
      const rejectMessage = () =>
        this.disconnect(error("The WebSocket consumer rejected a message"));
      try {
        void Promise.resolve(this.options.onMessage(event.text)).catch(rejectMessage);
      } catch {
        rejectMessage();
      }
    }
  };

  private command(value: object): void {
    this.scene.batch(() => this.scene.set(this.node, "command", JSON.stringify(value)));
  }

  private disconnect(reason: unknown): void {
    if (this.phase === "closing" || this.phase === "closed") return;
    clearTimeout(this.timer);
    this.phase = "closing";
    this.ready.reject(reason);
    this.write?.reject(reason);
    this.write = undefined;
    this.timer = setTimeout(() => this.finish(reason), 1500);
    try {
      this.command({ type: "close" });
    } catch {
      this.finish(reason);
    }
  }

  private finish(reason: unknown): void {
    if (this.phase === "closed") return;
    this.phase = "closed";
    clearTimeout(this.timer);
    this.ready.reject(reason);
    this.write?.reject(reason);
    this.write = undefined;
    const warnCleanup = () =>
      warnOnce(
        "secure-socket-cleanup",
        "C22_SECURE_SOCKET",
        "A native socket cleanup operation failed. The connection has been retired.",
      );
    const cleanup = (operation: () => void) => {
      try {
        operation();
      } catch {
        warnCleanup();
      }
    };
    cleanup(() => this.options.signal?.removeEventListener("abort", this.abort));
    cleanup(() =>
      this.scene.batch(() => {
        cleanup(() => this.unsubscribe?.());
        cleanup(() => this.scene.set(this.node, "command", ""));
        cleanup(() => this.scene.set(this.node, "event", ""));
        cleanup(() => this.scene.set(this.node, "control", "STOP"));
        cleanup(() => this.scene.remove(this.scene.root, this.node));
      }),
    );
    this.retire();
    this.terminal.resolve(undefined);
    if (!this.reachedOpen) return;
    const warnObserver = () =>
      warnOnce(
        "secure-socket-close-listener",
        "C22_SECURE_SOCKET",
        "The native socket close observer failed after the connection was retired.",
      );
    try {
      void Promise.resolve(this.options.onClose()).catch(warnObserver);
    } catch {
      warnObserver();
    }
  }
}

/** Owns task lifetime only. Application authentication and request multiplexing are consumer policy. */
export function createSecureTextSockets(scene: SceneGraphPort, taskType: string) {
  const active = new Set<NativeTextSocket>();
  let disposed = false;
  const connect: ConnectSecureTextSocket = async (options) => {
    if (disposed || active.size >= 4)
      throw error("The native socket owner has no available connections");
    if (options.signal?.aborted) throw cancellationReason(options.signal);
    const url = options.url.length <= 2048 && secureEndpoint.exec(options.url);
    if (!url || url[0] !== options.url)
      throw error("An absolute WSS endpoint without credentials, query, or fragment is required");
    if (
      !options.protocol ||
      options.protocol.length > 128 ||
      /[^!#$%&'*+.^_`|~0-9A-Za-z-]/.test(options.protocol)
    )
      throw error("Exactly one WebSocket subprotocol is required");
    const endpoint = url[1] === undefined ? `${url[0]}/` : url[0];
    const socket = new NativeTextSocket(scene, taskType, endpoint, options, () =>
      active.delete(socket),
    );
    active.add(socket);
    return socket.start();
  };
  return {
    connect,
    async dispose() {
      disposed = true;
      await Promise.all(Array.from(active, (socket) => socket.close()));
    },
  };
}
