/// <reference path="../types/normalize-colors.d.ts" />
import normalizeColor from "@react-native/normalize-colors";
import { RokuHostError } from "../scene/sceneGraph.types";

/** Same numeric result as React Native on Android: a signed 32-bit 0xAARRGGBB
 * integer. Unparseable strings give `undefined`, as upstream does. */
export function processColor(color?: number | string | null): number | null | undefined {
  if (color === undefined || color === null) return color;
  if (typeof color === "object")
    throw new RokuHostError(
      "C05_PLATFORM_COLOR",
      "Platform colors (PlatformColor, DynamicColorIOS) do not exist on Roku; use a color string or number",
    );
  const normalized = normalizeColor(color);
  if (normalized === null || normalized === undefined) return undefined;
  // normalizeColor returns 0xRRGGBBAA; move alpha first and keep the value signed like Android.
  return (normalized << 24) | (normalized >>> 8) | 0;
}

/** Roku has no named system colors. Calling this explains that instead of
 * returning a value that would later fail to render. */
export function PlatformColor(..._names: string[]): never {
  throw new RokuHostError(
    "C05_PLATFORM_COLOR",
    "PlatformColor is not available on Roku: platform colors do not exist here. Use a color string or number",
  );
}
