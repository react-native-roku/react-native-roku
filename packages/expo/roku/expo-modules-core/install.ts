/**
 * Builds and installs `globalThis.expo`, the object that Expo's native side
 * defines before any JavaScript runs on iOS and Android (ios/Core/Modules/CoreModule.swift
 * in expo-modules-core). Roku's runtime has no such native side and no `window`,
 * so the library's own lazy install (ensureNativeModulesAreInstalled.native.js,
 * which stops at `typeof window === 'undefined'`) never runs. react-native-roku
 * runs this once before the app's code instead (`setup` in package.json).
 *
 * Members, as the library and the libraries on top of it read them:
 *
 *   EventEmitter, NativeModule, SharedObject, SharedRef   the classes (classes.ts)
 *   modules                                              name -> module (modules.ts)
 *   uuidv4(), uuidv5(name, namespace)                    uuid.ts
 *   getViewConfig(module, view)                          an empty view config: react-native-roku
 *                                                        does not use view configs, and a
 *                                                        missing config only makes the
 *                                                        library warn
 *   reloadAppAsync(reason)                               a Roku channel cannot restart itself
 *   installOnUIRuntime(holder)                           Roku has no UI worklet runtime
 *   isRunningOnQuest                                     false
 *   expoModulesCoreVersion                               the library version this was written for
 *   cacheDir                                             Roku's cache file system, "cachefs:/"
 *   documentsDir                                         undefined: a channel has no documents folder
 */
import { warnOnce } from "../shared/warn.ts";
import { EventEmitter, NativeModule, SharedObject, SharedRef } from "./classes.ts";
import { createModules } from "./modules.ts";
import { createUuidFunctions } from "./uuid.ts";

/** The expo-modules-core release this package was written against (SDK 58). */
export const EXPO_MODULES_CORE_VERSION = "58.2.1";

export interface InstallOptions {
  lookup(name: string): object | null | undefined;
  randomBytes(length: number): Uint8Array;
}

export interface ExpoGlobal {
  EventEmitter: typeof EventEmitter;
  NativeModule: typeof NativeModule;
  SharedObject: typeof SharedObject;
  SharedRef: typeof SharedRef;
  modules: Record<string, unknown>;
  uuidv4(): string;
  uuidv5(name: string, namespace: string): string;
  getViewConfig(
    moduleName: string,
    viewName?: string,
  ): { validAttributes: Record<string, unknown>; directEventTypes: Record<string, unknown> };
  reloadAppAsync(reason?: string): Promise<void>;
  installOnUIRuntime(holder?: unknown): void;
  isRunningOnQuest: boolean;
  expoModulesCoreVersion: { version: string; major: number; minor: number; patch: number };
  cacheDir: string;
  documentsDir: string | undefined;
}

export function createExpoGlobal(options: InstallOptions): ExpoGlobal {
  const { uuidv4, uuidv5 } = createUuidFunctions(options.randomBytes);
  const [major = 0, minor = 0, patch = 0] = EXPO_MODULES_CORE_VERSION.split(".").map(Number);
  return {
    EventEmitter,
    NativeModule,
    SharedObject,
    SharedRef,
    modules: createModules({ lookup: options.lookup, NativeModule }),
    uuidv4,
    uuidv5,
    getViewConfig: () => ({ validAttributes: {}, directEventTypes: {} }),
    async reloadAppAsync() {
      warnOnce(
        "reloadAppAsync",
        "A Roku channel cannot restart itself from JavaScript, so reloadAppAsync does nothing.",
      );
    },
    installOnUIRuntime() {
      warnOnce(
        "installOnUIRuntime",
        "Roku has no worklet UI runtime, so installOnUIRuntime does nothing.",
      );
    },
    isRunningOnQuest: false,
    expoModulesCoreVersion: { version: EXPO_MODULES_CORE_VERSION, major, minor, patch },
    cacheDir: "cachefs:/",
    documentsDir: undefined,
  };
}

/** Installs `globalThis.expo` on `target` unless something already did, and returns it. */
export function installExpoGlobal(target: { expo?: unknown }, options: InstallOptions): ExpoGlobal {
  target.expo ??= createExpoGlobal(options);
  return target.expo as ExpoGlobal;
}
