/**
 * The `setup` of expo-modules-core on Roku: installs `globalThis.expo` before the
 * app's code runs (see install.ts for what is in it).
 *
 * Why this has to exist: the real library installs the global from native code on iOS
 * and Android and, as a fallback, from `ensureNativeModulesAreInstalled`, which
 * returns early when `typeof window === 'undefined'`. Roku has no `window`. Every
 * Expo library then fails at import, because EventEmitter.js, NativeModule.js,
 * SharedObject.js and SharedRef.js read `globalThis.expo.<Class>` at the top level.
 */
import { TurboModuleRegistry } from "react-native";
import { getRandomBytes } from "react-native-roku/crypto";
import { installExpoGlobal, type ExpoGlobal } from "./install.ts";

/** The part of react-native-roku's platform object this uses: none. */
type RokuPlatform = object;

export function installFromRuntime(): ExpoGlobal {
  return installExpoGlobal(globalThis as { expo?: unknown }, {
    lookup: (name) => TurboModuleRegistry.get(name) as object | null,
    randomBytes: getRandomBytes,
  });
}

export default function setup(_platform: RokuPlatform): void {
  installFromRuntime();
}
