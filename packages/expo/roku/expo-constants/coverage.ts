/**
 * What expo-constants 58.0.16 gets from its native side on Roku.
 *
 * `ExponentConstants` is a module made of constants (the keys of the iOS and Android
 * constants services) and one function. The library spreads every member onto
 * `Constants`, and derives `expoConfig`, `expoGoConfig`, `easConfig`, `manifest` and
 * `manifest2` from `manifest`. Every member of `Constants` is classified here.
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

export const members: Table = {
  name: no("the library discards it; it is not a constant"),
  appOwnership: works,
  debugMode: works,
  deviceName: partial("always 'Roku': react-native-roku has no device model name for modules yet"),
  deviceYearClass: no("a phone benchmark; not defined by the iOS or Android module either"),
  executionEnvironment: works,
  experienceUrl: no("an Expo Go and dev client address"),
  expoRuntimeVersion: no("expo-updates and Expo Go only"),
  expoVersion: no("Expo Go only"),
  isDetached: no("legacy: not defined by the iOS or Android module"),
  intentUri: no("an Android intent"),
  isHeadless: works,
  linkingUri: no("an Expo Go link; createURL does not need it for a build with its own scheme"),
  manifest: works,
  manifest2: no("an expo-updates manifest; null, as in a build without expo-updates"),
  expoConfig: works,
  expoGoConfig: partial(
    "the library answers with the embedded config, as in any bare build; there is no Expo Go section",
  ),
  easConfig: partial(
    "the library answers with the embedded config; the app config has no eas section at run time",
  ),
  sessionId: works,
  statusBarHeight: works,
  systemFonts: partial("always empty: a Roku channel draws with the fonts it packaged"),
  systemVersion: no("Android only"),
  supportedExpoSdks: no("Expo Go only"),
  platform: partial("{ roku: {} }; iOS and Android put build numbers there"),
  getWebViewUserAgentAsync: partial("resolves null, as on tvOS: there is no web view"),
  __unsafeNoWarnManifest: works,
  __unsafeNoWarnManifest2: no("an expo-updates manifest; null"),
};

/** Native modules the library asks for. */
export const modules: Table = {
  ExponentConstants: works,
  ExpoUpdates: no("absent: Constants then reads the manifest of the app config"),
  EXDevLauncher: no("absent: it is read through NativeModules and must not answer with a stub"),
};
