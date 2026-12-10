/**
 * Replaces expo-modules-core/build/Platform.js.
 *
 * Why: the library's file picks its `select` by `typeof window !== 'undefined'`.
 * Roku has no `window`, so it takes the other branch, which reads
 * `process.env.EXPO_OS`, a value Expo's Babel preset inlines at build time. The
 * Roku build does not set it, so every `Platform.select(...)` from expo-modules-core
 * (expo-linking's Schemes.js calls it at import) returns `undefined`, and a
 * development build warns "process.env.EXPO_OS is not defined" on every start.
 *
 * What this does instead: the same contract with react-native's `Platform.OS`
 * ("roku") as the system name. `select` follows the library's own non-window rule:
 * the system's key, then `native`, then `default`, else `undefined`. The fields about
 * the DOM are false (there is none) and `isAsyncDebugging` is false (there is no
 * remote debugger). If react-native-roku ever defines `process.env.EXPO_OS = "roku"`,
 * this file can be dropped.
 */
import { Platform as ReactNativePlatform } from "react-native";

type Specifics<T> = { [system: string]: T | undefined };

function select<T>(specifics: Specifics<T>): T | undefined {
  const os: string = ReactNativePlatform.OS;
  if (Object.hasOwn(specifics, os)) return specifics[os];
  if (os !== "web" && Object.hasOwn(specifics, "native")) return specifics.native;
  if (Object.hasOwn(specifics, "default")) return specifics.default;
  return undefined;
}

const Platform = {
  /** Denotes the running platform. Roku reports "roku". */
  OS: ReactNativePlatform.OS as string,
  select,
  isDOMAvailable: false,
  canUseEventListeners: false,
  canUseViewport: false,
  isAsyncDebugging: false,
  isQuest:
    (globalThis as { expo?: { isRunningOnQuest?: boolean } }).expo?.isRunningOnQuest ?? false,
};

export default Platform;
