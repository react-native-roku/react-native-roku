/**
 * What expo-modules-core 58.2.1 gets from its native side on Roku.
 *
 * On iOS and Android the native side installs `globalThis.expo` before any JavaScript
 * runs. Every name of that object, and every member of the classes on it, is
 * classified here (works / partial / not-on-roku, see ../shared/coverage.ts).
 * coverage.test.mjs reads the library's own declaration files and fails when a name is
 * missing here, so a new upstream member shows up as a failing test.
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

/** The members of `globalThis.expo` (ts-declarations/global.d.ts, ios/Core/Modules/CoreModule.swift). */
export const globals: Table = {
  modules: partial(
    "resolves a name through react-native-roku's by-name registry; a name nobody registered gets a stand-in that warns once (see modules.ts)",
  ),
  EventEmitter: works,
  NativeModule: works,
  SharedObject: partial("release() does nothing: no native object is held on Roku"),
  SharedRef: partial("nativeRefType is always 'unknown'; no native object is held on Roku"),
  uuidv4: works,
  uuidv5: works,
  getViewConfig: partial(
    "returns an empty view config: react-native-roku looks views up by name and does not use view configs",
  ),
  reloadAppAsync: no(
    "a Roku channel cannot restart itself from JavaScript; it warns once and resolves",
  ),
  installOnUIRuntime: no("Roku has no worklet UI runtime; it warns once and returns"),
  isRunningOnQuest: works,
  expoModulesCoreVersion: works,
  cacheDir: partial("Roku's cache file system, 'cachefs:/', which the system may clear"),
  documentsDir: no("a Roku channel has no documents folder; undefined"),
  __expo_app_identifier__: no(
    "not set: it is a per-app suffix for view names, which Roku does not need",
  ),
};

/** The members of EventEmitter (ts-declarations/EventEmitter.d.ts). */
export const eventEmitter: Table = {
  addListener: works,
  removeListener: works,
  removeAllListeners: works,
  emit: works,
  listenerCount: works,
  startObserving: works,
  stopObserving: works,
};

/** The members of NativeModule, SharedObject and SharedRef beyond EventEmitter's. */
export const classMembers: Table = {
  ViewPrototypes: works,
  __expo_module_name__: works,
  release: partial("does nothing on Roku"),
  nativeRefType: partial("always 'unknown' on Roku"),
};

/**
 * Native module names the Expo libraries in the SDK ask for with
 * `requireOptionalNativeModule`, or in a try/catch, or through `NativeModules`, to find
 * out whether the module exists. Each reads as absent on Roku (modules.ts, ABSENT_MODULES).
 * Names that a library in this package supplies are classified in that library's table.
 */
export const probedModules: Table = {
  ExpoGo: no("Expo Go does not exist on Roku; isRunningInExpoGo() is false"),
  ExpoUpdates: no("expo-updates is not supported; Constants.manifest comes from the app config"),
  ExpoModulesCoreJSLogger: no("the native-to-JavaScript log bridge is not installed"),
  ExpoStatusBar: no("a TV has no status bar; the library handles the module being absent"),
  ExpoFontUtils: no(
    "renderToImageAsync needs a font-to-image service; the library throws ERR_UNAVAILABLE",
  ),
  ExpoObserve: no("Expo's metrics observer is an iOS and Android feature"),
  ExpoDevMenu: no("there is no development menu on Roku"),
  ExpoAppMetrics: no("Expo's app metrics are an iOS and Android feature"),
  NativeModulesProxy: no("the legacy module proxy; the library falls back to the module registry"),
  NativeUnimoduleProxy: no(
    "the legacy module proxy; absent as in a project without the old bridge",
  ),
  EXDevLauncher: no("the development launcher does not exist on Roku"),
  ExponentKernel: no("Expo Go's kernel does not exist on Roku"),
};
