import { nativeFontPackaged } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";

/**
 * `expo-font` on Roku. A Roku channel packages its fonts when it is built, from
 * `roku.config.json` "fonts", so there is nothing to load at run time: a font
 * the build packaged is loaded, and asking for one it did not fails with the
 * change to make, instead of leaving the app waiting on a font that never
 * arrives. The file each `useFonts` or `loadAsync` entry names is not read.
 */

/** A font file: a `require()`d asset, a URI, or `{ uri, display }`. Not read on Roku. */
export type FontSource =
  string | number | { readonly uri?: unknown; readonly display?: FontDisplay };
export type UnloadFontOptions = { readonly display?: FontDisplay };

export const FontDisplay = Object.freeze({
  AUTO: "auto",
  SWAP: "swap",
  BLOCK: "block",
  FALLBACK: "fallback",
  OPTIONAL: "optional",
} as const);
export type FontDisplay = (typeof FontDisplay)[keyof typeof FontDisplay];

const requested = new Set<string>();
const families = (map: string | Record<string, unknown>) =>
  typeof map === "string" ? [map] : Object.keys(map);

/** The fonts that are known not to be packaged; none before a root mounts. */
function unpackaged(map: string | Record<string, unknown>): string[] {
  return families(map).filter((family) => nativeFontPackaged(family) === false);
}

function notPackaged(missing: readonly string[]): RokuHostError {
  const [first] = missing;
  return new RokuHostError(
    "C04_FONT_ASSET",
    `Roku channels package their fonts when they are built, and ${missing
      .map((family) => `"${family}"`)
      .join(", ")} ${missing.length === 1 ? "is" : "are"} not in roku.config.json "fonts". ` +
      `Add each file under "assets" with the name your code uses, for example ` +
      `{"fonts": {"assets": {"${first}": "./assets/fonts/${first}.ttf"}}}.`,
  );
}

/** True when the channel packaged this font family or face. */
export function isLoaded(fontFamily: string): boolean {
  return nativeFontPackaged(fontFamily) === true;
}

/** Always false: packaged fonts are ready before the app renders. */
export function isLoading(_fontFamily: string): boolean {
  return false;
}

/** The packaged fonts this app asked for through `useFonts` or `loadAsync`. */
export function getLoadedFonts(): string[] {
  return [...requested].filter(isLoaded);
}

/** Resolves when every font is packaged; rejects with the roku.config.json change otherwise. */
export async function loadAsync(
  fontFamilyOrFontMap: string | Record<string, FontSource>,
  _source?: FontSource,
): Promise<void> {
  const missing = unpackaged(fontFamilyOrFontMap);
  if (missing.length) throw notPackaged(missing);
  for (const family of families(fontFamilyOrFontMap)) requested.add(family);
}

/** Packaged fonts stay with the channel; this resolves. */
export async function unloadAsync(
  _fontFamilyOrFontMap: string | Record<string, UnloadFontOptions>,
  _options?: UnloadFontOptions,
): Promise<void> {}

/** Packaged fonts stay with the channel; this resolves. */
export async function unloadAllAsync(): Promise<void> {}

/**
 * `[true, null]` when every font is packaged. A font the build did not package
 * throws during render, so the error screen names the roku.config.json change
 * rather than `if (!loaded) return null` leaving the screen blank.
 */
export function useFonts(map: string | Record<string, FontSource>): [boolean, Error | null] {
  const missing = unpackaged(map);
  if (missing.length) throw notPackaged(missing);
  for (const family of families(map)) requested.add(family);
  return [true, null];
}

/** Rendering glyphs to an image file is not available on Roku. */
export async function renderToImageAsync(_glyphs: string, _options?: unknown): Promise<never> {
  throw new RokuHostError(
    "C21_FONT_IMAGE",
    "Rendering text to an image file is not available on Roku; draw the glyphs with Text",
  );
}
