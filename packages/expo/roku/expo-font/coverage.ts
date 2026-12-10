/**
 * What expo-font 58.0.12 gets from its native side on Roku.
 *
 * A Roku channel packages its fonts when it is built, so "loading" a font tells the
 * text engine that a family name stands for a file the build already packaged.
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

export const loader: Table = {
  getLoadedFonts: partial(
    "lists the families registered since the app started; a font the channel packaged and the app never loaded is not listed, because the platform can answer 'has' but not list",
  ),
  loadAsync: works,
  loadFontFamilyAsync: partial(
    "registers the regular face under the family name; other weights and italics come from fonts.families in roku.config.json, and the first call with several faces says so",
  ),
  unloadAsync: no(
    "not defined, as on iOS and Android: the library throws ERR_UNAVAILABLE; a packaged font cannot be unloaded",
  ),
  unloadAllAsync: no("not defined, as on iOS and Android: the library throws ERR_UNAVAILABLE"),
  isLoaded: no("web only: the library does not call it on a native platform"),
};

export const utils: Table = {
  renderToImageAsync: no(
    "ExpoFontUtils is absent: rendering text to an image needs a service the platform does not offer to modules yet; the library throws ERR_UNAVAILABLE",
  ),
};

export const modules: Table = {
  ExpoFontLoader: works,
  ExpoFontUtils: no("absent by design (see utils)"),
};
