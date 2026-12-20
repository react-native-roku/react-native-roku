/**
 * The classes of Expo's native module system, in JavaScript: what the real
 * expo-modules-core expects to find on `globalThis.expo`. On iOS and Android
 * they are implemented in C++; this is the same contract written the way the
 * library's own web polyfill (build/polyfill/CoreModule.js) writes it.
 *
 * Nothing here is enumerable that a native object would not have as an own
 * property, because expo-constants spreads its module (`...nativeConstants`).
 */

// The listener signature is whatever an Expo module emits.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Listener = (...args: any[]) => void;
export interface EventSubscription {
  remove(): void;
}

const listenersByEmitter = new WeakMap<object, Map<string, Set<Listener>>>();

function listenersOf(emitter: object): Map<string, Set<Listener>> {
  let listeners = listenersByEmitter.get(emitter);
  if (!listeners) listenersByEmitter.set(emitter, (listeners = new Map()));
  return listeners;
}

/** Expo's event emitter. Events are delivered synchronously, in the order listeners were added. */
export class EventEmitter {
  addListener(eventName: string, listener: Listener): EventSubscription {
    const listeners = listenersOf(this);
    let set = listeners.get(eventName);
    if (!set) listeners.set(eventName, (set = new Set()));
    const first = set.size === 0;
    set.add(listener);
    if (first) this.startObserving(eventName);
    return { remove: () => this.removeListener(eventName, listener) };
  }

  removeListener(eventName: string, listener: Listener): void {
    const listeners = listenersOf(this);
    const set = listeners.get(eventName);
    if (!set?.delete(listener)) return;
    if (set.size === 0) {
      listeners.delete(eventName);
      this.stopObserving(eventName);
    }
  }

  removeAllListeners(eventName: string): void {
    const listeners = listenersOf(this);
    const had = (listeners.get(eventName)?.size ?? 0) > 0;
    listeners.delete(eventName);
    if (had) this.stopObserving(eventName);
  }

  /** A listener that throws is logged and does not stop the others, as in native. */
  emit(eventName: string, ...args: unknown[]): void {
    for (const listener of [...(listenersOf(this).get(eventName) ?? [])]) {
      try {
        listener(...args);
      } catch (error) {
        console.error(error);
      }
    }
  }

  listenerCount(eventName: string): number {
    return listenersOf(this).get(eventName)?.size ?? 0;
  }

  /** Called when the first listener for an event arrives. A subclass overrides it. */
  startObserving(_eventName: string): void {}
  /** Called when the last listener for an event leaves. A subclass overrides it. */
  stopObserving(_eventName: string): void {}
}

function hidden(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, {
    value,
    enumerable: false,
    writable: true,
    configurable: true,
  });
}

/**
 * The base of a native module. `ViewPrototypes` holds the functions a module's views
 * expose to refs; `__expo_module_name__` is set by the registry that hands the module out.
 */
export class NativeModule extends EventEmitter {
  constructor() {
    super();
    hidden(this, "ViewPrototypes", {});
    hidden(this, "__expo_module_name__", undefined);
  }
}

/** A native object that lives until `release()`. Nothing native is held on Roku. */
export class SharedObject extends EventEmitter {
  release(): void {}
}

/** A shared object that refers to a native value of a named type. */
export class SharedRef extends SharedObject {
  nativeRefType: string = "unknown";
}
