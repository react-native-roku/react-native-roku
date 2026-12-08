import { warnOnce } from "../host/degrade";
import { Platform as RokuPlatform } from "../react-native/environment";

/** The classes of Expo's native module system, in JavaScript (see `expoModulesCore.ts`). */

type Listener = (...args: any[]) => void;
type EventsMap = Record<string, Listener>;
export interface EventSubscription {
  remove(): void;
}

type EventListeners = Map<PropertyKey, Map<Listener, object>>;
const listenersByEmitter = new WeakMap<object, EventListeners>();

function createEventListeners(emitter: object): EventListeners {
  const listeners: EventListeners = new Map();
  listenersByEmitter.set(emitter, listeners);
  return listeners;
}

function warnExpoObserver(): void {
  warnOnce(
    "expo-event-observer",
    "C03_EXPO_EVENT_OBSERVER",
    "An Expo native event listener failed. Other listeners still receive the event.",
  );
}

const warnExpoObservation = () =>
  warnOnce(
    "expo-native-event-observation",
    "C03_EXPO_EVENT_OBSERVER",
    "Expo could not update native event observation. JavaScript subscriptions still work.",
  );

function updateExpoObservation(work: () => unknown): void {
  try {
    const result = work();
    if (result != null && (typeof result === "object" || typeof result === "function"))
      void Promise.resolve(result).catch(warnExpoObservation);
  } catch {
    warnExpoObservation();
  }
}

/** A runtime-owned notification must give each subscribed listener a turn. */
export function notifyExpoHostEvent<Events extends EventsMap, Name extends keyof Events>(
  emitter: EventEmitter<Events>,
  name: Name,
  ...args: Parameters<Events[Name]>
): void {
  const listeners = listenersByEmitter.get(emitter)?.get(name);
  for (const listener of [...(listeners?.keys() ?? [])]) {
    try {
      void Promise.resolve(listener(...args)).catch(warnExpoObserver);
    } catch {
      warnExpoObserver();
    }
  }
}

/** Expo's event emitter, in JavaScript. */
export class EventEmitter<Events extends EventsMap = Record<never, never>> {
  readonly #listeners = createEventListeners(this);
  // Expo's native emitters call these when the first listener arrives and the last leaves.
  startObserving?(eventName: keyof Events): void;
  stopObserving?(eventName: keyof Events): void;
  addListener<Name extends keyof Events>(name: Name, listener: Events[Name]): EventSubscription {
    let registrations = this.#listeners.get(name);
    if (!registrations) this.#listeners.set(name, (registrations = new Map()));
    const first = !registrations.size;
    const registration = registrations.get(listener) ?? {};
    registrations.set(listener, registration);
    if (first) updateExpoObservation(() => this.startObserving?.(name));
    return {
      remove: () => {
        if (this.#listeners.get(name)?.get(listener) === registration)
          this.removeListener(name, listener);
      },
    };
  }
  removeListener<Name extends keyof Events>(name: Name, listener: Events[Name]): void {
    const set = this.#listeners.get(name);
    if (!set?.delete(listener)) return;
    if (!set.size) {
      this.#listeners.delete(name);
      updateExpoObservation(() => this.stopObserving?.(name));
    }
  }
  removeAllListeners(name: keyof Events): void {
    if (this.#listeners.delete(name)) updateExpoObservation(() => this.stopObserving?.(name));
  }
  emit<Name extends keyof Events>(name: Name, ...args: Parameters<Events[Name]>): void {
    for (const listener of [...(this.#listeners.get(name)?.keys() ?? [])]) listener(...args);
  }
  listenerCount<Name extends keyof Events>(name: Name): number {
    return this.#listeners.get(name)?.size ?? 0;
  }
}

/** The base of a native module: an event emitter. */
export class NativeModule<
  Events extends EventsMap = Record<never, never>,
> extends EventEmitter<Events> {}

/** A native object that lives until `release()`. */
export class SharedObject<
  Events extends EventsMap = Record<never, never>,
> extends EventEmitter<Events> {
  /** Nothing native is held on Roku, so there is nothing to free. */
  release(): void {}
}

/** A shared object that refers to a native value of a named type. */
export class SharedRef<
  NativeRefType extends string = "unknown",
  Events extends EventsMap = Record<never, never>,
> extends SharedObject<Events> {
  nativeRefType: NativeRefType = "unknown" as NativeRefType;
}

/** A general error for Expo modules. `code` tells kinds of error apart without a subclass. */
export class CodedError extends Error {
  code: string;
  info?: any;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "CodedError";
  }
}

/** Thrown when a property or method does not exist on the running platform. */
export class UnavailabilityError extends CodedError {
  constructor(moduleName: string, propertyName: string) {
    super(
      "ERR_UNAVAILABLE",
      `The method or property ${moduleName}.${propertyName} is not available on ${RokuPlatform.OS}, are you sure you've linked all the native dependencies properly?`,
    );
    this.name = "UnavailabilityError";
  }
}
