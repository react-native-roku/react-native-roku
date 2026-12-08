import { degraded } from "../host/degrade";
import { nativeFontImages, nativeFontPackaged } from "../react-native/environment";
import { processColor } from "../react-native/processColor";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { FontImageSource } from "./fontImages";

/**
 * `expo-font` on Roku. A Roku channel packages its fonts when it is built, from
 * `roku.config.json` "fonts", so there is nothing to load at run time: a font
 * the build packaged is loaded, and asking for one it did not succeeds, says
 * once in development which roku.config.json change would package it, and draws
 * text in the default font. The file each `useFonts` or `loadAsync` entry names is not read.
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

/** Text in a font the build did not package draws in the default font, so loading it still succeeds. */
function notPackaged(missing: readonly string[]): void {
  const [first] = missing;
  degraded(
    "C04_FONT_ASSET",
    `Roku channels package their fonts when they are built, and ${missing
      .map((family) => `"${family}"`)
      .join(
        ", ",
      )} ${missing.length === 1 ? "is" : "are"} not in roku.config.json "fonts"; text that uses ${
      missing.length === 1 ? "it" : "them"
    } draws in the default font. ` +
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

/** Resolves. A font the build did not package is reported once in development; text in it draws in the default font. */
export async function loadAsync(
  fontFamilyOrFontMap: string | Record<string, FontSource>,
  _source?: FontSource,
): Promise<void> {
  const missing = unpackaged(fontFamilyOrFontMap);
  if (missing.length) notPackaged(missing);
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
 * `[true, null]`, so the screen renders. A font the build did not package is
 * reported once in development with the roku.config.json change, and text that
 * uses it draws in the default font.
 */
export function useFonts(map: string | Record<string, FontSource>): [boolean, Error | null] {
  const missing = unpackaged(map);
  if (missing.length) notPackaged(missing);
  for (const family of families(map)) requested.add(family);
  return [true, null];
}

export interface RenderToImageOptions {
  readonly fontFamily?: string;
  readonly size?: number;
  readonly color?: string;
  readonly lineHeight?: number;
}
export type RenderToImageResult = FontImageSource;

/** Renders text from a packaged font to a temporary image on the SDK host. */
export async function renderToImageAsync(
  glyphs: string,
  options: RenderToImageOptions = {},
): Promise<RenderToImageResult> {
  const images = nativeFontImages();
  if (!images)
    throw new RokuHostError("C21_FONT_IMAGE", "The Roku host has no packaged font image service");
  const color = processColor(options.color ?? "black");
  if (color == null) throw new TypeError("Expected a color for the font image");
  return images.renderText(glyphs, {
    family: options.fontFamily,
    size: options.size ?? 24,
    color,
    lineHeight: options.lineHeight,
  });
}
