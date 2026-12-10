import type { ComponentType } from "react";
import { nativeDeviceServices } from "../react-native/environment";
import { registeredNativeComponents } from "../react-native/nativeComponentFallback";
import { registeredNativeModules } from "../react-native/nativeModuleStubs";
import {
  aliasNativeViewHandle,
  unaliasNativeViewHandle,
  type NativeViewHandle,
} from "../react-native/nativeViewHandle";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { DeviceStorage } from "./DeviceServices";

/** One named section of the channel's persistent storage. Values are strings. */
export interface RokuStorageSection {
  /** The keys in the section. Rejects with C21_STORAGE_HOST when the host cannot list them. */
  keys(): Promise<string[]>;
  read(key: string): Promise<string | null>;
  /** Writes the value; `null` removes the key. */
  write(key: string, value: string | null): Promise<void>;
}

/**
 * The ref handle of a native component: what `findNodeHandle`, `measure` and the focus
 * methods work on. Made by `RokuPlatform.viewHandle`.
 */
export type RokuViewHandle = NativeViewHandle;

/**
 * What the platform offers a library's Roku code. Every method looks up the
 * device when it is called, not when the module is created, so a library can
 * create its module while it loads, before the app has a screen.
 */
export interface RokuPlatform {
  storage(section: string): RokuStorageSection;
  /**
   * The ref handle of a native component. `root` is a ref to the View (from react-native) the
   * component renders as its outermost view. The handle has that view's node handle
   * (findNodeHandle returns the same number for both), its measure and focus methods, and
   * the component's own `methods`, which win over the view's (for example its own setNativeProps).
   */
  viewHandle<T extends object>(root: { readonly current: unknown }, methods: T): T & RokuViewHandle;
}

/** The default export of a library's Roku file: builds the native module once. */
export type RokuNativeModuleFactory = (platform: RokuPlatform) => object;

/**
 * The default export of a library's Roku file for a native view: builds the component
 * once. The component gets the props the library passes and the ref, as any component does.
 */
// The library's own props are unknown here, so they are not typed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RokuNativeComponentFactory = (platform: RokuPlatform) => ComponentType<any>;

async function listKeys(storage: DeviceStorage, section: string): Promise<string[]> {
  if (storage.keys) return storage.keys(section);
  if (storage.sync) return storage.sync.keys(section);
  throw new RokuHostError(
    "C21_STORAGE_HOST",
    "This host cannot list the keys of a storage section",
  );
}

const platform: RokuPlatform = {
  storage: (section) => ({
    keys: async () => listKeys(nativeDeviceServices().storage, section),
    read: async (key) => nativeDeviceServices().storage.read(section, key),
    write: async (key, value) => nativeDeviceServices().storage.write(section, key, value),
  }),
  viewHandle(root, methods) {
    // A ref that is not mounted gives no view: the view's own methods then do nothing.
    const view = () => (root.current as NativeViewHandle | null | undefined) ?? null;
    const handle: NativeViewHandle = {
      get nativeID() {
        return view()?.nativeID ?? "";
      },
      measure: (callback) => view()?.measure(callback),
      measureInWindow: (callback) => view()?.measureInWindow(callback),
      measureLayout: (relative, success, failure) =>
        // A handle made here stands for its view, so measure against that view.
        view()?.measureLayout(unaliasNativeViewHandle(relative) ?? relative, success, failure),
      requestTVFocus: () => view()?.requestTVFocus(),
      focus: () => view()?.focus(),
      setNativeProps: (props) => view()?.setNativeProps(props),
    };
    Object.defineProperties(handle, Object.getOwnPropertyDescriptors(methods));
    return aliasNativeViewHandle(handle, view) as never;
  },
};

const factories = new Map<string, RokuNativeModuleFactory>();
const modules = new Map<string, object>();

/**
 * Supplies a native module by name, for `TurboModuleRegistry.get`,
 * `TurboModuleRegistry.getEnforcing` and `NativeModules[name]`. The factory runs
 * once, the first time the name is looked up. The generated application entry
 * calls this for each module an installed library declares in its package.json.
 */
export function registerNativeModule(name: string, factory: RokuNativeModuleFactory): void {
  if (factories.has(name))
    throw new RokuHostError(
      "C03_NATIVE_REGISTRY",
      `The native module ${JSON.stringify(name)} is already registered`,
    );
  factories.set(name, factory);
  registeredNativeModules.find ??= (wanted) => {
    let module = modules.get(wanted);
    const factory = module ? undefined : factories.get(wanted);
    if (factory) modules.set(wanted, (module = factory(platform)));
    return module;
  };
}

const componentFactories = new Map<string, RokuNativeComponentFactory>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const components = new Map<string, ComponentType<any>>();

/**
 * Supplies a native view by name, for `requireNativeComponent`, `codegenNativeComponent`
 * and `NativeComponentRegistry.get`. The factory runs once, the first time the name is
 * looked up. The generated application entry calls this for each component an installed
 * library declares in its package.json. A module and a component may share a name.
 */
export function registerNativeComponent(name: string, factory: RokuNativeComponentFactory): void {
  if (componentFactories.has(name))
    throw new RokuHostError(
      "C03_NATIVE_REGISTRY",
      `The native component ${JSON.stringify(name)} is already registered`,
    );
  componentFactories.set(name, factory);
  registeredNativeComponents.find ??= (wanted) => {
    let component = components.get(wanted);
    const factory = component ? undefined : componentFactories.get(wanted);
    if (factory) components.set(wanted, (component = factory(platform)));
    return component;
  };
}
