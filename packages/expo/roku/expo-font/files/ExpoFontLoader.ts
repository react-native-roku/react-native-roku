/**
 * Replaces expo-font/build/ExpoFontLoader.js.
 *
 * Why: the library's file is
 *
 *   typeof window === 'undefined' ? { getLoadedFonts() { return []; }, loadAsync() {...}, ... }
 *                                  : requireNativeModule('ExpoFontLoader')
 *
 * Roku has no `window`, so the library takes the first branch (a stand-in built for
 * server rendering) and never asks for the native module: no font is ever
 * registered. This file asks for the module through `globalThis.expo.modules`, which
 * is what `requireNativeModule` does on iOS and Android, and fails the same way
 * when the module is missing.
 */
type ModulesHolder = { expo?: { modules?: Record<string, unknown> } };

const loader = (globalThis as ModulesHolder).expo?.modules?.ExpoFontLoader;
if (!loader) throw new Error("Cannot find native module 'ExpoFontLoader'");

export default loader;
