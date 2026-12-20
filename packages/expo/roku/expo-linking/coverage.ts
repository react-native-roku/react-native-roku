/**
 * What expo-linking 58.0.17 gets from its native side on Roku.
 *
 * `ExpoLinking` is the library's one native module (two functions and one event).
 * The rest of its calls go to react-native's `Linking`, which react-native-roku provides
 * itself; they are listed so the whole boundary is in one place.
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

export const module: Table = {
  getLinkingURL: works,
  clearInitialURL: works,
  onURLReceived: works,
  addListener: works,
};

/** Calls the library makes on react-native's `Linking` (src/react-native/linking.ts in react-native-roku). */
export const reactNativeLinking: Table = {
  getInitialURL: works,
  addEventListener: works,
  openURL: no(
    "a Roku channel cannot open another app or address; it rejects with C09_EXTERNAL_URL",
  ),
  canOpenURL: partial("always resolves false: nothing on a Roku can be opened by address"),
  openSettings: no("a channel cannot open Roku's settings; it warns and does nothing"),
  sendIntent: no("Android only; the library throws ERR_UNAVAILABLE before it gets there"),
};

/** Other modules the library reads. */
export const modules: Table = {
  ExpoLinking: works,
  ExponentConstants: works,
};
