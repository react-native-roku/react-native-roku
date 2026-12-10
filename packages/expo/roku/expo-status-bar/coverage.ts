/**
 * What expo-status-bar 58.0.5 gets from its native side on Roku.
 *
 * A TV has no status bar. This package declares nothing for the library: its one
 * native module, `ExpoStatusBar`, is read with `requireOptionalNativeModule` and stays
 * absent, so the library's optional calls are skipped, and the `StatusBar` it renders
 * is react-native's, which react-native-roku already provides.
 */
import { no, works, count, type Table } from "../shared/coverage.ts";

export { count };

export const module: Table = {
  getVerticalBarEdge: no("iOS 27 only; the module is absent, so the library skips the call"),
  setVerticalBarBehavior: no("iOS 27 only; the module is absent, so the library skips the call"),
  addListener: no("the module is absent, so the library does not subscribe"),
  onVerticalBarEdgeChange: no("iOS 27 only; never emitted"),
};

/** react-native's `StatusBar` and `Appearance`, called by the library, provided by react-native-roku. */
export const reactNative: Table = {
  StatusBar: works,
  Appearance: works,
  useColorScheme: works,
};
