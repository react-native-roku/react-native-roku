/**
 * What expo-status-bar 58.0.5 gets from its native side on Roku.
 *
 * A TV has no status bar. This package declares the library's one native module,
 * `ExpoStatusBar`, absent (`null` in package.json), which also makes the library the
 * app's own and not react-native-roku's rewrite of it. The library reads the module with
 * `requireOptionalNativeModule`, gets `null`, and skips its optional calls; the
 * `StatusBar` it renders is react-native's, which react-native-roku provides.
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
