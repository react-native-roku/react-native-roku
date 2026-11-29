import { useEffect, useRef, useState, type ComponentType } from "react";
import { AppRegistry } from "../application/AppRegistry";
import { RokuHostError } from "../scene/sceneGraph.types";

/**
 * The parts of the `expo` package that app code imports on its own:
 * `registerRootComponent`, the event hooks used with `expo-video` and other
 * modules, and a JavaScript `EventEmitter`. Expo's native module system does
 * not exist on Roku: `requireNativeModule` throws.
 */

type Listener = (...args: any[]) => void;
export interface EventSubscription {
  remove(): void;
}

/** Expo's event emitter, in JavaScript. */
export class EventEmitter<Events extends Record<string, Listener> = Record<string, Listener>> {
  readonly #listeners = new Map<keyof Events, Set<Listener>>();
  addListener<Name extends keyof Events>(name: Name, listener: Events[Name]): EventSubscription {
    let set = this.#listeners.get(name);
    if (!set) this.#listeners.set(name, (set = new Set()));
    set.add(listener);
    return { remove: () => this.removeListener(name, listener) };
  }
  removeListener<Name extends keyof Events>(name: Name, listener: Events[Name]): void {
    this.#listeners.get(name)?.delete(listener);
  }
  removeAllListeners(name: keyof Events): void {
    this.#listeners.delete(name);
  }
  emit<Name extends keyof Events>(name: Name, ...args: Parameters<Events[Name]>): void {
    for (const listener of [...(this.#listeners.get(name) ?? [])]) listener(...args);
  }
  listenerCount(name: keyof Events): number {
    return this.#listeners.get(name)?.size ?? 0;
  }
}

interface Emitter {
  addListener(name: string, listener: Listener): EventSubscription;
}

/** The latest payload of `eventName`, or `initialValue` before the first one. */
export function useEvent<T>(
  emitter: Emitter,
  eventName: string,
  initialValue: T | null = null,
): T | null {
  const [value, setValue] = useState<T | null>(initialValue);
  useEffect(() => {
    const subscription = emitter.addListener(eventName, (payload: T) => setValue(payload));
    return () => subscription.remove();
  }, [emitter, eventName]);
  return value;
}

/** Calls the latest `listener` for each `eventName` while mounted. */
export function useEventListener(emitter: Emitter, eventName: string, listener: Listener): void {
  const latest = useRef(listener);
  latest.current = listener;
  useEffect(() => {
    const subscription = emitter.addListener(eventName, (...args: unknown[]) =>
      latest.current(...args),
    );
    return () => subscription.remove();
  }, [emitter, eventName]);
}

/** Registers the app as Expo does, under the key `main`. `react-native-roku add` builds
 * the component directly instead, so this matters only to a registry-mode entry. */
export function registerRootComponent(component: ComponentType<any>): void {
  AppRegistry.registerComponent("main", () => component);
}

export const isRunningInExpoGo = (): boolean => false;

/** Expo native modules do not exist on Roku. */
export function requireNativeModule(name: string): never {
  throw new RokuHostError(
    "C03_NATIVE_MODULE",
    `No Expo native module ${name} is installed in the Roku host`,
  );
}
export const requireOptionalNativeModule = (_name: string): null => null;
