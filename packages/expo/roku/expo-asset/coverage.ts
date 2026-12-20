/**
 * What expo-asset 58.0.21 gets from its native side on Roku.
 *
 * `ExpoAsset.downloadAsync` is the one native function. A Roku channel's assets are
 * packaged with it, so the address the build gave is the answer.
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

export const module: Table = {
  downloadAsync: partial(
    "answers the address it is given: right for packaged pkg:/ assets; an http(s) address stays remote, because Roku has no file to download to",
  ),
};

/** What the library reads from ExpoUpdates, which is absent. */
export const updates: Table = {
  isEnabled: no(
    "expo-updates is not supported; absent, so assets are not resolved through updates",
  ),
  isUsingEmbeddedAssets: no("expo-updates is not supported"),
  localAssets: no("expo-updates is not supported"),
};

export const modules: Table = {
  ExpoAsset: works,
  ExpoUpdates: no("absent by design"),
  ExpoGo: no("absent: the library's isRunningInExpoGo() is false"),
  ExponentKernel: no("absent: read through NativeModules and must not answer with a stub"),
};
