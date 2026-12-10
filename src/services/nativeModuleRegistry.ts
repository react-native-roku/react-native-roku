import { nativeDeviceServices } from "../react-native/environment";
import { registeredNativeModules } from "../react-native/nativeModuleStubs";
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
 * What the platform offers a library's Roku code. Every method looks up the
 * device when it is called, not when the module is created, so a library can
 * create its module while it loads, before the app has a screen.
 */
export interface RokuPlatform {
  storage(section: string): RokuStorageSection;
}

/** The default export of a library's Roku file: builds the native module once. */
export type RokuNativeModuleFactory = (platform: RokuPlatform) => object;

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
