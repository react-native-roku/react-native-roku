/**
 * What the `expo` package 58.1.1 needs on Roku.
 *
 * `expo`'s main file is `Expo.js`: its exports are mostly re-exports of expo-modules-core,
 * plus `registerRootComponent`, `useEvent` and `useEventListener`; and it first loads
 * `Expo.fx.js`, whose imports run at startup. The exports and those side effects are
 * classified here. The library runs unchanged except for one file (see package.json
 * "files"), and on its plain files, not its `.native` ones (see the README).
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

export const exports: Table = {
  disableErrorHandling: works,
  registerRootComponent: works,
  isRunningInExpoGo: works,
  getExpoGoProjectConfig: works,
  EventEmitter: works,
  SharedObject: partial("release() does nothing on Roku"),
  SharedRef: partial("release() does nothing on Roku"),
  NativeModule: works,
  UnavailabilityError: works,
  CodedError: works,
  requireNativeModule: partial(
    "finds modules this package or another companion registered; a name nobody registered gives a stand-in that warns once, not the library's usual throw",
  ),
  requireOptionalNativeModule: partial(
    "returns null for the names Expo libraries probe by absence; any other unregistered name gives the stand-in",
  ),
  requireNativeView: partial(
    "finds views a companion registered (ViewManagerAdapter_<module>); expo-linear-gradient's is",
  ),
  registerWebModule: partial(
    "a name nobody registered already has a stand-in, which it returns instead of creating the web module",
  ),
  reloadAppAsync: no("a Roku channel cannot restart itself; it warns once and resolves"),
  installOnUIRuntime: no("Roku has no worklet UI runtime; it warns once"),
  Platform: works,
  uuid: works,
  createSnapshotFriendlyRef: works,
  useReleasingSharedObject: works,
  useReleasingSharedObjectWithLifecycle: works,
  PermissionStatus: works,
  createPermissionHook: works,
  useEvent: works,
  useEventListener: works,
};

/** What `Expo.fx.js` does at startup. */
export const startup: Table = {
  "./winter": works,
  "./async-require": works,
  "expo-asset": works,
  "expo/virtual/rsc": works,
  "./async-require/messageSocket": no(
    "the browser's development-server socket; replaced by an empty file, because it needs window.location and throws at import",
  ),
  ExpoGo: no("absent: isRunningInExpoGo() is false, so no Expo Go error handler is installed"),
  EXDevLauncher: no(
    "absent: read through NativeModules; only turns off one development log filter",
  ),
  "AppRegistry.registerComponent('main', AppEntryNotFound)": partial(
    "development builds only: registers a placeholder under 'main' that registerRootComponent replaces",
  ),
};
