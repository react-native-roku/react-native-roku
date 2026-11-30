import { RokuHostError } from "../scene/sceneGraph.types";
import { NativeModules } from "./environment";
import { nativeModuleStub } from "./nativeModuleStubs";
type Listener = (...values: unknown[]) => void;
/** JavaScript event delivery; native capabilities still require an explicit installed port. */
export class EventEmitter {
  private readonly listeners = new Map<string, Set<Listener>>();
  addListener(name: string, listener: Listener) {
    const entries = this.listeners.get(name) ?? new Set();
    entries.add(listener);
    this.listeners.set(name, entries);
    let active = true;
    return {
      remove: () => {
        if (!active) return;
        active = false;
        entries.delete(listener);
        if (!entries.size) this.listeners.delete(name);
      },
    };
  }
  emit(name: string, ...values: unknown[]): void {
    for (const listener of [...(this.listeners.get(name) ?? [])]) listener(...values);
  }
  removeAllListeners(name?: string): void {
    if (name == null) this.listeners.clear();
    else this.listeners.delete(name);
  }
  listenerCount(name: string): number {
    return this.listeners.get(name)?.size ?? 0;
  }
}
export const DeviceEventEmitter = new EventEmitter();
export class NativeEventEmitter {
  constructor(
    private readonly native?: {
      addListener?(name: string): void;
      removeListeners?(count: number): void;
    } | null,
  ) {}
  addListener(name: string, listener: Listener) {
    this.native?.addListener?.(name);
    const subscription = DeviceEventEmitter.addListener(name, listener);
    let active = true;
    return {
      remove: () => {
        if (!active) return;
        active = false;
        subscription.remove();
        this.native?.removeListeners?.(1);
      },
    };
  }
  emit(name: string, ...values: unknown[]): void {
    DeviceEventEmitter.emit(name, ...values);
  }
}
export const UIManager = Object.freeze({
  // This host has no Fabric view-manager registry. Renderer capabilities are separate ports.
  getViewManagerConfig: (_name: string): null => null,
  dispatchViewManagerCommand(): never {
    throw new RokuHostError(
      "C03_NATIVE_MANAGER",
      "No Fabric view manager is installed in the Roku host",
    );
  },
});
/** What to do about a library's Android or iOS part, which Roku cannot load. */
const nativeLibraryAdvice =
  'It belongs to a library with Android or iOS code and no Roku adapter. Give Roku its own version: map the library to a file in roku.config.json "modules", or use a .roku.tsx file next to the importing file.';
export function requireNativeComponent(name: string): never {
  throw new RokuHostError(
    "C03_NATIVE_COMPONENT",
    `Native component ${name} has no installed Roku view manager. ${nativeLibraryAdvice}`,
  );
}
export const TurboModuleRegistry = Object.freeze({
  // Libraries probe with get() and carry on without the module; that stays null.
  get: (_name: string): null => null,
  /**
   * Roku's own modules first, otherwise a warning stub, so a library that asks
   * for its Android or iOS module at import time still loads.
   */
  getEnforcing(name: string): object {
    let own: unknown;
    try {
      own = (NativeModules as Record<string, unknown>)[name];
    } catch {
      // Roku's own modules need a mounted root; a library importing earlier gets a stub.
    }
    return (own as object | undefined) ?? nativeModuleStub(name);
  },
});
export const Share = Object.freeze({
  share: async (): Promise<never> => {
    throw new RokuHostError("C21_SHARE", "The Roku host has no external share destination");
  },
});
export { Keyboard } from "./keyboard";
