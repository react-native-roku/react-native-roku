import { RokuHostError } from "../scene/sceneGraph.types";
import {
  viewForNativeTag,
  parentOfNativeTag,
  nativeTagDescendsFrom,
  requestNativeAccessibilityFocus,
  type NativeViewHandle,
} from "./nativeViewHandle";
import { LayoutAnimation } from "./layoutAnimation";
import { degraded, warnOnce } from "../host/degrade";
import { nativeComponentFor } from "./nativeComponentFallback";
import { NativeModules } from "./environment";
import { nativeModuleStub, registeredNativeModules } from "./nativeModuleStubs";
type Listener = (...values: unknown[]) => void;
const emitterListeners = new WeakMap<EventEmitter, Map<string, Set<Listener>>>();

function dispatchEvent(listeners: Set<Listener> | undefined, invoke: (listener: Listener) => void) {
  for (const listener of [...(listeners ?? [])]) invoke(listener);
}
/** JavaScript event delivery; native capabilities still require an explicit installed port. */
export class EventEmitter {
  private readonly listeners = new Map<string, Set<Listener>>();
  constructor() {
    emitterListeners.set(this, this.listeners);
  }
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
        if (!entries.size && this.listeners.get(name) === entries) this.listeners.delete(name);
      },
    };
  }
  emit(name: string, ...values: unknown[]): void {
    dispatchEvent(this.listeners.get(name), (listener) => listener(...values));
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

/** Native adapters can own their subscription error policy without changing JS emit(). */
export function emitDeviceEventFromHost(name: string, invoke: (listener: Listener) => void): void {
  dispatchEvent(emitterListeners.get(DeviceEventEmitter)?.get(name), invoke);
}
const warnNativeListenerRemoval = () =>
  warnOnce(
    "native-event-emitter-removal",
    "C03_NATIVE_MODULE",
    "NativeEventEmitter could not remove native listeners. The JavaScript subscriptions are retired.",
  );

export class NativeEventEmitter {
  constructor(
    private readonly native?: {
      addListener?(name: string): void;
      removeListeners?(count: number): void;
    } | null,
  ) {
    if (arguments.length && native == null)
      degraded(
        "C03_NATIVE_MODULE",
        "NativeEventEmitter has no native module on Roku; it receives JavaScript events only.",
        "C03_NATIVE_MODULE:NativeEventEmitter",
      );
  }
  addListener(name: string, listener: Listener) {
    this.native?.addListener?.(name);
    const subscription = DeviceEventEmitter.addListener(name, listener);
    let active = true;
    return {
      remove: () => {
        if (!active) return;
        active = false;
        const before = DeviceEventEmitter.listenerCount(name);
        subscription.remove();
        if (DeviceEventEmitter.listenerCount(name) < before) this.removeNativeListeners(1);
      },
    };
  }
  emit(name: string, ...values: unknown[]): void {
    DeviceEventEmitter.emit(name, ...values);
  }
  /** How many listeners the app has on `name`; React Native counts them on the shared device emitter. */
  listenerCount(name: string): number {
    return DeviceEventEmitter.listenerCount(name);
  }
  removeAllListeners(name: string): void {
    const count = DeviceEventEmitter.listenerCount(name);
    DeviceEventEmitter.removeAllListeners(name);
    if (count) this.removeNativeListeners(count);
  }
  private removeNativeListeners(count: number): void {
    try {
      const result: unknown = this.native?.removeListeners?.(count);
      if (result != null && (typeof result === "object" || typeof result === "function"))
        void Promise.resolve(result).catch(warnNativeListenerRemoval);
    } catch {
      warnNativeListenerRemoval();
    }
  }
}
function unsupportedTreeMutation(): never {
  throw new RokuHostError(
    "C03_NATIVE_MANAGER",
    "The React renderer owns the SceneGraph tree. A Fabric tree mutation cannot be applied on Roku.",
  );
}
function noTouchResponder(): void {
  degraded(
    "C03_NATIVE_MANAGER",
    "Roku has no native touch responder to assign or clear.",
    "UIManager.responder",
  );
}
export const UIManager = Object.freeze({
  getConstants: () => ({}),
  getConstantsForViewManager: (_name: string) => undefined,
  hasViewManagerConfig: (_name: string) => false,
  lazilyLoadView: (_name: string) => null,
  getDefaultEventTypes: () => [] as string[],
  focus: (tag: number) => viewForNativeTag(tag)?.focus(),
  blur: (_tag: number) => {
    degraded(
      "C03_NATIVE_MANAGER",
      "Roku requires a focus destination; UIManager.blur leaves focus in place.",
    );
  },
  setChildren: (..._args: unknown[]) => unsupportedTreeMutation(),
  manageChildren: (..._args: unknown[]) => unsupportedTreeMutation(),
  createView: (..._args: unknown[]) => unsupportedTreeMutation(),
  updateView: (tag: number, _name: string, props: Readonly<Record<string, unknown>>) =>
    viewForNativeTag(tag)?.setNativeProps(props),
  findSubviewIn(_tag: number, _point: number[], _callback: (...values: number[]) => void): never {
    throw new RokuHostError(
      "C03_NATIVE_MANAGER",
      "The Roku remote has no touch hit-test result for findSubviewIn.",
    );
  },
  setJSResponder: (_tag: number, _blockNativeResponder: boolean) => noTouchResponder(),
  clearJSResponder: noTouchResponder,
  configureNextLayoutAnimation: LayoutAnimation.configureNext,
  setLayoutAnimationEnabledExperimental(_enabled: boolean) {
    degraded(
      "C32_PLATFORM_API",
      "Roku applies layout immediately; enabling Android layout animation has no effect.",
    );
  },
  measure: (tag: number, callback: Parameters<NativeViewHandle["measure"]>[0]) =>
    viewForNativeTag(tag)?.measure(callback),
  measureInWindow: (tag: number, callback: Parameters<NativeViewHandle["measureInWindow"]>[0]) =>
    viewForNativeTag(tag)?.measureInWindow(callback),
  measureLayout(
    tag: number,
    ancestor: number,
    failure: (reason: Error) => void,
    success: Parameters<NativeViewHandle["measureLayout"]>[1],
  ) {
    const view = viewForNativeTag(tag),
      base = viewForNativeTag(ancestor);
    const failed = () =>
      failure(new RokuHostError("C03_VIEW_HANDLE", "No relative layout for these mounted tags"));
    if (view && base) view.measureLayout(base, success, failed);
    else failed();
  },
  measureLayoutRelativeToParent(
    tag: number,
    failure: (reason: Error) => void,
    success: Parameters<NativeViewHandle["measureLayout"]>[1],
  ) {
    const view = viewForNativeTag(tag),
      parent = parentOfNativeTag(tag);
    const failed = () =>
      failure(
        new RokuHostError("C03_VIEW_HANDLE", "No relative layout for this mounted tag and parent"),
      );
    if (view && parent) view.measureLayout(parent, success, failed);
    else failed();
  },
  viewIsDescendantOf: (tag: number, ancestor: number, callback: (result: boolean[]) => void) =>
    callback([nativeTagDescendsFrom(tag, ancestor)]),
  sendAccessibilityEvent(tag: number, type: number) {
    // Android TYPE_VIEW_FOCUSED and TYPE_VIEW_ACCESSIBILITY_FOCUSED.
    if (type === 8 || type === 32768) requestNativeAccessibilityFocus(tag);
    else
      degraded(
        "C25_ACCESSIBILITY_EVENT",
        "Only focus events are forwarded to the Roku accessibility host.",
      );
  },
  // This host has no Fabric view-manager registry. Renderer capabilities are separate ports.
  getViewManagerConfig: (_name: string): null => null,
  // There is no native view to receive the command, so it is dropped.
  dispatchViewManagerCommand(): void {
    degraded(
      "C03_NATIVE_MANAGER",
      "No Fabric view manager is installed in the Roku host; the view manager command is dropped.",
    );
  },
});
export { nativeLibraryAdvice } from "./nativeComponentFallback";
/** A native component without a Roku view manager draws its children; see `unknownNativeComponent`. */
export function requireNativeComponent(name: string) {
  return nativeComponentFor(name);
}
export const TurboModuleRegistry = /* @__PURE__ */ Object.freeze({
  // Preserve a null probe for unknown modules. Published VectorIcons uses
  // get(), rather than getEnforcing(), for its packaged glyph images; the build
  // registers Roku's RNVectorIcons when that library is installed.
  get(name: string) {
    return registeredNativeModules.find?.(name) ?? null;
  },
  /**
   * Roku's own modules first, otherwise a warning stub, so a library that asks
   * for its Android or iOS module at import time still loads.
   */
  getEnforcing(name: string): object {
    let own: unknown = registeredNativeModules.find?.(name);
    if (own) return own as object;
    // Declared absent: React Native's own error for a module that is not in the binary.
    if (own === null)
      throw new Error(
        `TurboModuleRegistry.getEnforcing(...): '${name}' could not be found. Verify that a module by this name is registered in the native binary.`,
      );
    try {
      if (Object.hasOwn(NativeModules, name))
        own = (NativeModules as Record<string, unknown>)[name];
    } catch {
      // Roku's own modules need a mounted root; a library importing earlier gets a stub.
    }
    return (own as object | undefined) ?? nativeModuleStub(name);
  },
});
/** React Native resolves `dismissedAction` when the person closes the sheet without sharing. */
export const Share = Object.freeze({
  sharedAction: "sharedAction",
  dismissedAction: "dismissedAction",
  share: async (): Promise<{ action: "dismissedAction"; activityType?: null }> => {
    degraded(
      "C21_SHARE",
      "The Roku host has no share destination; Share.share resolves as if the sheet was dismissed.",
    );
    return { action: "dismissedAction", activityType: null };
  },
});
export { Keyboard } from "./keyboard";
