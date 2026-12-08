import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type DependencyList,
  type RefObject,
} from "react";
import { degraded, warnOnce } from "../host/degrade";
import { Platform as RokuPlatform } from "../react-native/environment";
import { NativeEventEmitter } from "../react-native/nativeModules";
import { ExpoBlurView } from "./expoBlurView";
import { unknownNativeComponent } from "../react-native/nativeComponentFallback";
import { ExpoAVVideo } from "../media/expoAVVideo";
import { randomUUID } from "./crypto";
import {
  CodedError,
  EventEmitter,
  NativeModule,
  SharedObject,
  SharedRef,
  UnavailabilityError,
  type EventSubscription,
} from "./expoModuleClasses";
import { requireModule, requireOptionalModule } from "./expoNativeModules";
import { sha1 } from "./sha1";
import { encodeUtf8 } from "./utf8";

/**
 * `expo-modules-core`, and the same names from `expo` (Expo SDK 57 and later
 * re-export them from the main package). Expo's native module system does not
 * exist on Roku. What this adapter provides is the JavaScript half: errors,
 * the event emitter and shared object classes, permission helpers, `Platform`,
 * `uuid` and the hooks. A native module or view that nothing in react-native-roku
 * implements follows Rule 1 (docs/failure-policy.md): `requireNativeModule`
 * returns a stub that answers the way the module does on a platform without
 * the feature, and `requireNativeView` draws its children. See
 * `expoNativeModules.ts` for the per-module answers.
 */

export { CodedError, EventEmitter, NativeModule, SharedObject, SharedRef, UnavailabilityError };
export type { EventSubscription };

type Listener = (...args: any[]) => void;
export type PlatformSelectOSType =
  "ios" | "android" | "web" | "roku" | "native" | "electron" | "default";

/** Expo's `Platform`: the operating system and what the JavaScript environment offers. */
export const Platform = {
  OS: RokuPlatform.OS as string,
  select<T>(specifics: { [platform in PlatformSelectOSType]?: T }): T | undefined {
    return RokuPlatform.select(specifics as never) as T | undefined;
  },
  /** The DOM does not exist on Roku. */
  isDOMAvailable: false,
  canUseEventListeners: false,
  canUseViewport: false,
  isAsyncDebugging: false,
  isQuest: false,
};

export enum PermissionStatus {
  GRANTED = "granted",
  UNDETERMINED = "undetermined",
  DENIED = "denied",
}
export type PermissionExpiration = "never" | number;
export type PermissionResponse = {
  status: PermissionStatus;
  expires: PermissionExpiration;
  granted: boolean;
  canAskAgain: boolean;
};
export type PermissionHookOptions<Options extends object> = {
  get?: boolean;
  request?: boolean;
} & Options;

/** A permission hook from the module's get and request methods. */
export function createPermissionHook<
  Permission extends PermissionResponse,
  Options extends object,
>(methods: {
  requestMethod: (options?: Options) => Promise<Permission>;
  getMethod: (options?: Options) => Promise<Permission>;
}) {
  return function usePermission(
    options: PermissionHookOptions<Options> = {} as PermissionHookOptions<Options>,
  ): [Permission | null, () => Promise<Permission>, () => Promise<Permission>] {
    const mounted = useRef<object | null>({});
    const [status, setStatus] = useState<Permission | null>(null);
    const opaqueOptions = useRef<Record<string, unknown> | undefined>(undefined);
    const latestRequest = useRef<object | undefined>(undefined);
    const { get = true, request = false, ...rest } = options;
    const names = Object.keys(rest);
    const methodOptions = names.length ? (rest as unknown as Options) : undefined;
    let optionsKey: string | Record<string, unknown> | undefined;
    try {
      optionsKey = JSON.stringify(rest);
    } catch {
      // Providers can accept opaque JavaScript values such as BigInt or cycles.
      const values = rest as Record<string, unknown>;
      const previous = opaqueOptions.current;
      if (
        !previous ||
        names.length !== Object.keys(previous).length ||
        names.some(
          (name) =>
            !Object.prototype.hasOwnProperty.call(previous, name) ||
            !Object.is(previous[name], values[name]),
        )
      )
        opaqueOptions.current = values;
      optionsKey = opaqueOptions.current;
    }
    const beginPermission = useCallback(
      (method: "getMethod" | "requestMethod") => {
        const mount = mounted.current;
        const issued = {};
        latestRequest.current = issued;
        const result = (async () => {
          const response = await methods[method](methodOptions);
          if (mount && mounted.current === mount && latestRequest.current === issued)
            setStatus(response);
          return response;
        })();
        return { issued, result };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      },
      [optionsKey],
    );
    const getPermission = useCallback(() => beginPermission("getMethod").result, [beginPermission]);
    const requestPermission = useCallback(
      () => beginPermission("requestMethod").result,
      [beginPermission],
    );
    useEffect(() => {
      mounted.current ??= {};
      return () => {
        mounted.current = null;
      };
    }, []);
    useEffect(() => {
      const mount = mounted.current;
      const pending = request
        ? beginPermission("requestMethod")
        : get
          ? beginPermission("getMethod")
          : undefined;
      if (!pending) return;
      const { issued, result } = pending;
      void result.catch(() => {
        if (mount && mounted.current === mount && latestRequest.current === issued)
          warnOnce(
            "expo-permission-query",
            "C03_EXPO_PERMISSION",
            "An automatic permission check failed. The app can retry the permission operation.",
          );
      });
      return () => {
        if (latestRequest.current === issued) latestRequest.current = undefined;
      };
    }, [get, request, beginPermission]);
    return [status, requestPermission, getPermission];
  };
}

/** Web modules a package registered itself; `requireNativeModule` finds them first, as on the web. */
const registeredModules = new Map<string, object>();

/**
 * A module with a Roku answer (see `expoNativeModules.ts`), otherwise a stub that does
 * what the module does on a platform without the feature, with one development warning.
 */
export function requireNativeModule<ModuleType = any>(moduleName: string): ModuleType {
  return (registeredModules.get(moduleName) ?? requireModule(moduleName)) as ModuleType;
}
/** The module only when react-native-roku has an answer for it, otherwise `null`. */
export function requireOptionalNativeModule<ModuleType = any>(
  moduleName: string,
): ModuleType | null {
  return (registeredModules.get(moduleName) ??
    requireOptionalModule(moduleName)) as ModuleType | null;
}

const views = new Map<string, ComponentType<any>>();
/** A native view draws its children in a View, with one development warning. */
export function requireNativeViewManager<P = any>(
  moduleName: string,
  viewName?: string,
): ComponentType<P> {
  if (moduleName === "ExpoVideoView" && viewName === undefined)
    return ExpoAVVideo as ComponentType<P>;
  if (moduleName === "ExpoBlur" && viewName === "ExpoBlurView")
    return ExpoBlurView as ComponentType<P>;
  const name = viewName ? `${moduleName}.${viewName}` : moduleName;
  let view = views.get(name);
  if (!view) views.set(name, (view = unknownNativeComponent(name) as ComponentType<any>));
  return view;
}
export const requireNativeView = requireNativeViewManager;

/** Registers a web module class under its name and returns its one instance. */
export function registerWebModule<ModuleType extends new (...args: any[]) => object>(
  moduleImplementation: ModuleType,
  moduleName: string,
): InstanceType<ModuleType> {
  const instance = new moduleImplementation() as InstanceType<ModuleType>;
  registeredModules.set(moduleName, instance);
  return instance;
}

/** Roku cannot restart the running channel from JavaScript. */
export async function reloadAppAsync(_reason?: string): Promise<void> {
  degraded(
    "C32_PLATFORM_API",
    "reloadAppAsync cannot restart a Roku channel from JavaScript, so it does nothing.",
    "expo:reloadAppAsync",
  );
}
/** Worklet runtimes are not installed by this adapter. */
export function installOnUIRuntime(): void {}

/** A ref that snapshot tests print as `[React.ref]`. */
export function createSnapshotFriendlyRef<T>(): RefObject<T | null> {
  return { current: null, toJSON: () => "[React.ref]" } as RefObject<T | null>;
}

const sameDependencies = (a: DependencyList, b: DependencyList) =>
  a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

function runSharedObjectEffect(phase: "update" | "release", callback: () => void | Promise<void>) {
  const report = () => {
    const code = phase === "update" ? "C03_SHARED_OBJECT_UPDATE" : "C03_SHARED_OBJECT_RELEASE";
    warnOnce(
      code,
      code,
      `A shared object lifecycle ${phase} failed. The application can continue.`,
    );
  };
  try {
    void Promise.resolve(callback()).catch(report);
  } catch {
    report();
  }
}

/** A shared object that is released when the component unmounts or `dependencies` change. */
export function useReleasingSharedObject<T extends SharedObject>(
  factory: () => T,
  dependencies: DependencyList,
): T {
  const current = useRef<{ object: T; dependencies: DependencyList } | null>(null);
  if (!current.current || !sameDependencies(current.current.dependencies, dependencies))
    current.current = { object: factory(), dependencies };
  const object = current.current.object;
  useEffect(() => () => runSharedObjectEffect("release", () => object.release()), [object]);
  return object;
}

export type ReleasingSharedObjectLifecycleContext = {
  previousDependencies: DependencyList;
  dependencies: DependencyList;
};
export type ReleasingSharedObjectLifecycle<T extends SharedObject> = {
  factory: () => T;
  shouldRecreate?: (object: T, context: ReleasingSharedObjectLifecycleContext) => boolean;
  update?: (object: T, context: ReleasingSharedObjectLifecycleContext) => void | Promise<void>;
  release?: (object: T) => void;
};

/** `useReleasingSharedObject` with callbacks for what happens when dependencies change. */
export function useReleasingSharedObjectWithLifecycle<T extends SharedObject>(
  lifecycle: ReleasingSharedObjectLifecycle<T>,
  dependencies: DependencyList,
): T {
  const latest = useRef(lifecycle);
  latest.current = lifecycle;
  const state = useRef<{ object: T; dependencies: DependencyList } | null>(null);
  const pending = useRef<ReleasingSharedObjectLifecycleContext | null>(null);
  if (!state.current) state.current = { object: lifecycle.factory(), dependencies };
  else if (!sameDependencies(state.current.dependencies, dependencies)) {
    const context = { previousDependencies: state.current.dependencies, dependencies };
    if (lifecycle.shouldRecreate ? lifecycle.shouldRecreate(state.current.object, context) : true)
      state.current = { object: lifecycle.factory(), dependencies };
    else {
      state.current = { object: state.current.object, dependencies };
      pending.current = context;
    }
  }
  const object = state.current.object;
  useEffect(() => {
    const context = pending.current;
    if (!context) return;
    pending.current = null;
    runSharedObjectEffect("update", () => latest.current.update?.(object, context));
  });
  useEffect(
    () => () =>
      runSharedObjectEffect("release", () => {
        const release = latest.current.release;
        return release ? release(object) : object.release();
      }),
    [object],
  );
  return object;
}

/** Deprecated emitter over a module with `addListener`, `removeListeners` or observation hooks. */
export class LegacyEventEmitter {
  _listenerCount = 0;
  _nativeModule: Record<string, any>;
  _eventEmitter: NativeEventEmitter;
  constructor(nativeModule: Record<string, any>) {
    this._nativeModule = nativeModule;
    this._eventEmitter = new NativeEventEmitter(nativeModule as never);
  }
  addListener<T>(eventName: string, listener: (event: T) => void): EventSubscription {
    if (!this._listenerCount && this._nativeModule.startObserving)
      this._nativeModule.startObserving();
    this._listenerCount++;
    const subscription = this._eventEmitter.addListener(eventName, listener as Listener);
    return {
      remove: () => {
        this.removeSubscription(subscription);
      },
    };
  }
  removeAllListeners(_eventName: string): void {}
  removeSubscription(subscription: EventSubscription): void {
    subscription.remove();
    if (this._listenerCount > 0) this._listenerCount--;
    if (!this._listenerCount && this._nativeModule.stopObserving)
      this._nativeModule.stopObserving();
  }
  emit(eventName: string, ...params: any[]): void {
    this._eventEmitter.emit(eventName, ...params);
  }
}

export type ProxyNativeModule = {
  addListener: (eventName: string) => void;
  removeListeners: (count: number) => void;
  [key: string]: any;
};
/** The old registry of bridged modules. Roku has none, as on a platform without Expo's native modules. */
export const NativeModulesProxy: Record<string, ProxyNativeModule> = Object.freeze(
  Object.create(null),
);

/** Nothing here reports through Expo's error manager. */
export function disableErrorHandling(): void {}
/** Roku never runs in Expo Go. */
export const getExpoGoProjectConfig = (): null => null;

const namespaces = Object.freeze({
  dns: "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
  url: "6ba7b811-9dad-11d1-80b4-00c04fd430c8",
  oid: "6ba7b812-9dad-11d1-80b4-00c04fd430c8",
  x500: "6ba7b814-9dad-11d1-80b4-00c04fd430c8",
});
const hex = (bytes: ArrayLike<number>) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
function v5(name: string, namespace: string): string {
  const space = namespace.replace(/-/g, "");
  if (!/^[0-9a-fA-F]{32}$/.test(space)) throw new TypeError("uuid.v5 needs a UUID namespace");
  const bytes = new Uint8Array(16 + name.length * 3);
  for (let index = 0; index < 16; index++)
    bytes[index] = parseInt(space.slice(index * 2, index * 2 + 2), 16);
  const encoded = encodeUtf8(name);
  bytes.set(encoded, 16);
  const digest = sha1(bytes.subarray(0, 16 + encoded.length));
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const text = hex(digest.subarray(0, 16));
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20, 32)}`;
}
/** Version 4 UUIDs come from the device's cryptographic random source, the same as `expo-crypto`. */
export const uuid = Object.freeze({
  v4: (): string => randomUUID(),
  v5,
  namespace: namespaces,
});

export type TypedArray =
  | Int8Array
  | Int16Array
  | Int32Array
  | Uint8Array
  | Uint8ClampedArray
  | Uint16Array
  | Uint32Array
  | Float32Array
  | Float64Array;
export type IntBasedTypedArray = Int8Array | Int16Array | Int32Array;
export type UintBasedTypedArray = Uint8Array | Uint8ClampedArray | Uint16Array | Uint32Array;
export type FloatBasedTypedArray = Float32Array | Float64Array;
