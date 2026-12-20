/**
 * What expo-linear-gradient 58.0.4 gets from its native side on Roku.
 *
 * The library renders the native view `ExpoLinearGradient` (requested as
 * `ViewManagerAdapter_ExpoLinearGradient`). react-native-roku draws it with its own gradient,
 * on Roku's OpenGL Effect node (OS 16 and newer).
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

/** Props of the native view: ios/LinearGradientModule.swift and android/.../LinearGradientModule.kt. */
export const props: Table = {
  colors: partial(
    "two to eight colors; more are thinned evenly, and below OS 16 the view is filled with their average",
  ),
  startPoint: works,
  endPoint: works,
  locations: partial("one location per color; any other length is spread evenly, with a warning"),
  borderRadii: no(
    "Android only; the library does not send it on other platforms. Rounded corners come from the style's border radius",
  ),
  dither: no(
    "Android only; the library does not send it on other platforms, and Roku's Effect has no dither switch",
  ),
};

export const modules: Table = {
  ExpoLinearGradient: works,
};
