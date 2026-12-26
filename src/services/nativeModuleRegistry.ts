import type { ComponentType } from "react";
import { holdLaunchComplete, releaseLaunchComplete } from "../application/launchComplete";
import { degraded } from "../host/degrade";
import {
  nativeDeviceServices,
  nativeFontPackaged,
  nativeLinkingSystem,
  nativeRegisterPackagedFont,
  subscribeNativeSystem,
} from "../react-native/environment";
import { registeredNativeComponents } from "../react-native/nativeComponentFallback";
import { registeredNativeModules } from "../react-native/nativeModuleTable";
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
  /** Available for plain sections while a synchronous registry is mounted. */
  readonly sync?: {
    keys(): string[];
    read(key: string): string | null;
    /** Applies immediately or throws. The promise reports persistence. Pass null to remove. */
    write(key: string, value: string | null): Promise<void>;
  };
}

/**
 * The ref handle of a native component: what `findNodeHandle`, `measure` and the focus
 * methods work on. Made by `RokuPlatform.viewHandle`.
 */
export type RokuViewHandle = NativeViewHandle;

/** Deep links, as the launcher delivers them. */
export interface RokuLinking {
  /**
   * The link that opened the channel, or the latest one after it, or null. A link delivered
   * before the first screen mounted is found once a root is mounted; before that this is null.
   */
  current(): string | null;
  /** Calls `listener` with each later link, including ones that arrive before a root mounts. Returns the unsubscribe function. */
  subscribe(listener: (url: string) => void): () => void;
}

/** Roku's launch-complete signal, which Roku measures the channel's launch time up to. */
export interface RokuLaunch {
  /** Keeps the signal back, as a splash screen the app has not hidden yet does. No effect once the launch has completed. */
  hold(): void;
  /** Lets the signal go once the first screen is committed. */
  release(): void;
}

/** The fonts the channel packaged when it was built. */
export interface RokuFonts {
  /**
   * Makes the packaged font `face` answer to `family`. It needs a mounted root: before the
   * first screen mounts it does nothing, so call it from a factory's methods, not from setup.
   */
  registerPackaged(family: string, face: string): void;
  /** Whether the channel packaged a font family or face of this name. False before a root mounts. */
  has(family: string): boolean;
}

/**
 * What the platform offers a library's Roku code. Every method looks up the
 * device when it is called, not when the module is created, so a library can
 * create its module while it loads, before the app has a screen.
 */
export interface RokuPlatform {
  storage(section: string): RokuStorageSection;
  /**
   * The app's evaluated Expo or app config (`app.json`, `app.config.js`), or null when the app
   * has none. The build includes it only when the package that reads it says so with
   * `"appManifest": true` in its declaration; without that it is null, with one development
   * warning. It is parsed on first read.
   */
  readonly appManifest: Record<string, unknown> | null;
  readonly linking: RokuLinking;
  readonly launch: RokuLaunch;
  readonly fonts: RokuFonts;
  /**
   * The ref handle of a native component. `root` is a ref to the View (from react-native) the
   * component renders as its outermost view. The handle has that view's node handle
   * (findNodeHandle returns the same number for both), its measure and focus methods, and
   * the component's own `methods`, which win over the view's (for example its own setNativeProps).
   */
  viewHandle<T extends object>(root: { readonly current: unknown }, methods: T): T & RokuViewHandle;
}

/**
 * The default export of a library's `setup` file. It runs once, after every registration and
 * before the app's own code loads, for libraries whose native side installs globals before
 * JavaScript runs. A setup that throws is reported once and the app starts anyway.
 */
export type RokuSetup = (platform: RokuPlatform) => void;

/** The default export of a library's Roku file: builds the native module once. */
export type RokuNativeModuleFactory = (platform: RokuPlatform) => object;

/**
 * The default export of a library's Roku file for a native view: builds the component
 * once. The component gets the props the library passes and the ref, as any component does.
 */
// The library's own props are unknown here, so they are not typed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RokuNativeComponentFactory = (platform: RokuPlatform) => ComponentType<any>;

function plainRegistry(storage: DeviceStorage, section: string) {
  return section === "secure" ? undefined : storage.sync;
}

async function listKeys(storage: DeviceStorage, section: string): Promise<string[]> {
  if (storage.keys) return storage.keys(section);
  const registry = plainRegistry(storage, section);
  if (registry) return registry.keys(section);
  throw new RokuHostError(
    "C21_STORAGE_HOST",
    "This host cannot list the keys of a storage section",
  );
}

function synchronousStorage(section: string) {
  let storage: DeviceStorage;
  try {
    storage = nativeDeviceServices().storage;
  } catch (error) {
    if (
      error instanceof RokuHostError &&
      (error.code === "C01_ENVIRONMENT" || error.code === "C21_DEVICE_SERVICES")
    )
      return undefined;
    throw error;
  }
  return plainRegistry(storage, section);
}

function storageSection(section: string): RokuStorageSection {
  // A module can keep the methods across root changes. Never capture the host.
  const current = () => {
    const port = synchronousStorage(section);
    if (!port) throw new RokuHostError("C21_STORAGE_HOST", "Synchronous storage is unavailable");
    return port;
  };
  const sync: NonNullable<RokuStorageSection["sync"]> = {
    keys: () => current().keys(section),
    read: (key) => current().read(section, key),
    write(key, value) {
      const port = current();
      // A failed earlier write can roll back this key before our flush runs.
      // Check the same registry, even if a different root has mounted since.
      return port.write(section, key, value).then(() => {
        if (port.read(section, key) !== value)
          throw new RokuHostError(
            "C21_STORAGE_FLUSH",
            "The value changed before the registry confirmed persistence",
          );
      });
    },
  };
  return {
    keys: async () => listKeys(nativeDeviceServices().storage, section),
    read: async (key) => nativeDeviceServices().storage.read(section, key),
    write: async (key, value) => nativeDeviceServices().storage.write(section, key, value),
    get sync() {
      return synchronousStorage(section) ? sync : undefined;
    },
  };
}

let appManifestSource: (() => Record<string, unknown> | null) | undefined;
let appManifest: Record<string, unknown> | null | undefined;
const platform: RokuPlatform = {
  get appManifest() {
    if (appManifest !== undefined) return appManifest;
    if (!appManifestSource)
      degraded(
        "C03_NATIVE_MODULE",
        'platform.appManifest was read, but no installed package declares "appManifest": true in its "react-native-roku" field, so the app\'s config is not in the bundle and the value is null.',
        "app-manifest-not-declared",
      );
    return (appManifest = appManifestSource?.() ?? null);
  },
  linking: {
    current: () => nativeLinkingSystem()?.getSnapshot().linkingURL ?? null,
    subscribe: (listener) =>
      subscribeNativeSystem((event) => {
        if (event.type === "url" && typeof event.value === "string") listener(event.value);
      }),
  },
  launch: {
    hold() {
      holdLaunchComplete();
    },
    release: releaseLaunchComplete,
  },
  fonts: {
    registerPackaged: nativeRegisterPackagedFont,
    has: (family) => nativeFontPackaged(family) === true,
  },
  storage: storageSection,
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
const absent = new Set<string>();
function installModuleLookup(): void {
  registeredNativeModules.find ??= (wanted) => {
    let module = modules.get(wanted);
    const factory = module ? undefined : factories.get(wanted);
    if (factory) modules.set(wanted, (module = factory(platform)));
    // null says the name is known and not present; a real module of the name wins.
    return module ?? (absent.has(wanted) ? null : undefined);
  };
}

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
  installModuleLookup();
}

/**
 * States that a native module name is known and not present on Roku, for libraries that probe
 * a module by its absence. `NativeModules[name]` is then undefined, `TurboModuleRegistry.get`
 * returns null and `getEnforcing` throws React Native's "could not be found" error, with no
 * warning. A real module registered under the same name wins, whichever is declared first.
 * The generated application entry calls this for each name an installed library or companion
 * lists as `null` in its `nativeModules`.
 */
export function declareNativeModuleAbsent(name: string): void {
  absent.add(name);
  installModuleLookup();
}

/**
 * Where the generated entry hands over the app's evaluated config, for `RokuPlatform.appManifest`.
 * `source` runs on the first read.
 */
export function provideAppManifest(source: () => Record<string, unknown> | null): void {
  appManifestSource = source;
  appManifest = undefined;
}

/**
 * Runs one library's setup file. `load` returns the file's default export. The generated entry
 * calls this once per setup, after all registrations and before the app's entry loads. A setup
 * (or a file that fails to load) that throws is reported once and the app starts anyway.
 */
export function runNativeSetup(owner: string, load: () => RokuSetup): void {
  try {
    load()(platform);
  } catch (error) {
    degraded(
      "C03_NATIVE_MODULE",
      `The Roku setup of ${owner} failed, so the library may not work: ${error instanceof Error ? error.message : String(error)}`,
      `native-setup:${owner}`,
    );
  }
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

// Platform primitives used by independently installed animation backends.
export { observeScrollOffset } from "../react-native/scrollView";
export { styleComponent } from "../react-native/styleInterop";
export { rokuColor } from "../react-native/styleSheet";
export { degraded, warnOnce } from "../host/degrade";
