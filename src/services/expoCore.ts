import { useEffect, useRef, useState, type ComponentType } from "react";
import { AppRegistry } from "../application/AppRegistry";
import type { EventSubscription } from "./expoModulesCore";

export * from "./expoModulesCore";

/**
 * The `expo` package: everything `expo-modules-core` has (see
 * `expoModulesCore.ts`), plus `registerRootComponent`, `isRunningInExpoGo` and the
 * event hooks used with `expo-video` and other modules.
 */

type Listener = (...args: any[]) => void;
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
