import { warnOnce } from "../host/degrade";
import { nativeJsonRecord } from "./nativeJsonRecord";
import type { DomNode, TmValue } from "@roku-sdk/interfaces";
import { tmTransaction } from "@roku-sdk/solid";
import { RokuHostError } from "./sceneGraph.types";
import { inSdkTransaction } from "./SdkTransaction";
import type { SystemSnapshot } from "../react-native/NativeSystemState";

const warnInvalidPacket = () =>
  warnOnce(
    "device-facts-invalid-packet",
    "C31_DEVICE_FACTS",
    "Ignored a malformed native device facts packet.",
  );

const warnObserverFailure = () =>
  warnOnce(
    "device-facts-observer",
    "C31_DEVICE_FACTS_OBSERVER",
    "A native device facts observer failed. Subsequent observations are still delivered.",
  );

function notifyObserver<T>(listener: (value: T) => void, value: T): void {
  try {
    void Promise.resolve(listener(value)).catch(warnObserverFailure);
  } catch {
    warnObserverFailure();
  }
}

function clearProbeDeadline(timer: ReturnType<typeof setTimeout>): void {
  try {
    clearTimeout(timer);
  } catch {
    warnOnce(
      "device-facts-timer-cleanup",
      "C31_DEVICE_FACTS_TIMER_CLEANUP",
      "Roku could not clear a retired device facts deadline. The probe result is preserved.",
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSystemSnapshot(value: unknown): value is Partial<SystemSnapshot> {
  if (!isRecord(value)) return false;
  const { appState, colorScheme, appFocused, reduceMotion, screenReader, timeZone, network } =
    value;
  if (
    appState != null &&
    appState !== "active" &&
    appState !== "inactive" &&
    appState !== "background"
  )
    return false;
  if (colorScheme != null && colorScheme !== "light" && colorScheme !== "dark") return false;
  for (const preference of [appFocused, reduceMotion, screenReader])
    if (preference !== undefined && typeof preference !== "boolean") return false;
  if (timeZone !== undefined && typeof timeZone !== "string") return false;
  if (network === undefined) return true;
  if (!isRecord(network) || typeof network.connected !== "boolean") return false;
  if (network.connectionType !== undefined && typeof network.connectionType !== "string")
    return false;
  return network.internet === undefined || typeof network.internet === "boolean";
}

function observedMemoryLevel(level: unknown): string | undefined {
  if (typeof level === "string") return level.trim() ? level : undefined;
  if (typeof level !== "number" || typeof roku === "undefined") return;
  const levels = roku.MemoryLevel;
  if (level === levels?.NORMAL) return "normal";
  if (level === levels?.LOW) return "low";
  if (level === levels?.CRITICAL) return "critical";
}

/** Bounded raw DeviceInfo RPC. Codec policy lives in shared playback code. */
export class SdkDeviceFacts {
  private sequence = 0;
  private disposed = false;
  private tail?: Promise<void>;
  private current?: {
    id: number;
    resolve(value: unknown): void;
    reject(error: unknown): void;
    timer: ReturnType<typeof setTimeout>;
  };
  private readonly listeners = new Map<
    string,
    Set<(event: Readonly<Record<string, unknown>>) => void>
  >();
  private readonly reply = (value: unknown) => {
    const packet = nativeJsonRecord<{ id?: number; facts?: unknown; error?: string }>(
      value,
      warnInvalidPacket,
    );
    if (!packet) return;
    if (!this.current || packet.id !== this.current.id) return;
    const pending = this.current;
    this.current = undefined;
    clearProbeDeadline(pending.timer);
    if (packet.error) pending.reject(new RokuHostError("C31_DEVICE_FACTS", packet.error));
    else pending.resolve(packet.facts);
  };
  private readonly event = (value: unknown) => {
    if (this.disposed) return;
    const packet = nativeJsonRecord<Record<string, unknown>>(value, warnInvalidPacket);
    if (!packet) return;
    if (packet.type === "system") {
      if (!isSystemSnapshot(packet.snapshot)) return warnInvalidPacket();
      notifyObserver(this.onSystem, packet.snapshot);
    } else if (packet.type === "capabilities") {
      const { routeEpoch } = packet;
      if (typeof routeEpoch !== "number" || !Number.isSafeInteger(routeEpoch) || routeEpoch < 0)
        return warnInvalidPacket();
      for (const listener of this.listeners.get("onAudioRouteChanged") ?? [])
        notifyObserver(listener, { audioRouteEpoch: routeEpoch });
    } else if (packet.type === "memory") {
      const observed = observedMemoryLevel(packet.level);
      if (!observed) return warnInvalidPacket();
      const level = observed === "low" ? "warning" : observed;
      notifyObserver(this.onMemory, level);
      for (const listener of this.listeners.get("onResourcePressure") ?? [])
        notifyObserver(listener, { level });
    }
  };
  constructor(
    private readonly node: DomNode,
    private readonly onSystem: (snapshot: Partial<SystemSnapshot>) => void,
    private readonly onMemory: (level?: string) => void,
  ) {
    this.batch(() => {
      tmTransaction.setProperty(node, "onReply", this.reply as TmValue);
      tmTransaction.setProperty(node, "onEvent", this.event as TmValue);
    });
  }
  private batch(work: () => void) {
    inSdkTransaction(work);
  }
  probe(request: Readonly<Record<string, unknown>>): Promise<unknown> {
    let payload: string;
    try {
      if (!isRecord(request)) throw new TypeError();
      // Serialize once, before this request can wait behind another native operation.
      const { id: _id, toJSON: _toJSON, ...fields } = request;
      payload = JSON.stringify(fields);
    } catch {
      return Promise.reject(
        new RokuHostError("C31_DEVICE_FACTS", "Decoder request is not a serializable record"),
      );
    }
    if (payload.length > 16_384)
      return Promise.reject(
        new RokuHostError("C31_DEVICE_FACTS", "Decoder request exceeds the bridge limit"),
      );
    const send = () =>
      new Promise<unknown>((resolve, reject) => {
        if (this.disposed) {
          reject(new RokuHostError("C31_DEVICE_FACTS", "Device facts bridge retired"));
          return;
        }
        const id = ++this.sequence;
        const timer = setTimeout(() => {
          if (this.current?.id === id) {
            this.current = undefined;
            reject(new RokuHostError("C31_DEVICE_FACTS", "Device facts query timed out"));
          }
        }, 5000);
        this.current = { id, resolve, reject, timer };
        try {
          // Native code reads the final id from raw text even when it cannot parse the request.
          const wire = payload === "{}" ? `{"id":${id}}` : `${payload.slice(0, -1)},"id":${id}}`;
          this.batch(() => tmTransaction.setProperty(this.node, "request", wire));
        } catch (error) {
          if (this.current?.id === id) this.current = undefined;
          clearProbeDeadline(timer);
          reject(error);
        }
      });
    // Reserve the queue position before writing, even if a native callback
    // asks for another probe synchronously. The first request can then join
    // the mount transaction. Later requests wait for the previous reply.
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    const result = previous ? previous.then(send) : send();
    void result.then(release, release);
    return result;
  }
  addListener(
    name: string,
    listener: (event: Readonly<Record<string, unknown>>) => void,
  ): { remove(): void } {
    const listeners = this.listeners.get(name) ?? new Set();
    listeners.add(listener);
    this.listeners.set(name, listeners);
    return {
      remove: () => {
        listeners.delete(listener);
        if (!listeners.size && this.listeners.get(name) === listeners) this.listeners.delete(name);
      },
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const pending = this.current;
    this.current = undefined;
    if (pending) {
      clearProbeDeadline(pending.timer);
      pending.reject(new RokuHostError("C31_DEVICE_FACTS", "Device facts bridge retired"));
    }
    for (const listeners of this.listeners.values()) listeners.clear();
    this.listeners.clear();
    this.batch(() => {
      tmTransaction.setProperty(this.node, "request", JSON.stringify({ type: "dispose" }));
      tmTransaction.setProperty(
        this.node,
        "onReply",
        null as unknown as TmValue,
        this.reply as TmValue,
      );
      tmTransaction.setProperty(
        this.node,
        "onEvent",
        null as unknown as TmValue,
        this.event as TmValue,
      );
    });
  }
}
