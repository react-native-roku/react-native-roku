/// <reference path="../types/normalize-colors.d.ts" />
import normalizeColor from "@react-native/normalize-colors";
import { degraded } from "../host/degrade";

/** Same numeric result as React Native on Android: a signed 32-bit 0xAARRGGBB
 * integer. Unparseable strings give `undefined`, as upstream does. */
export function processColor(color?: number | string | null): number | null | undefined {
  if (color === undefined || color === null) return color;
  if (typeof color === "object") {
    // Upstream also gives nothing for a color it cannot resolve.
    degraded(
      "C05_PLATFORM_COLOR",
      "Platform colors (PlatformColor, DynamicColorIOS) do not exist on Roku; processColor gives undefined for one.",
      "C05_PLATFORM_COLOR:processColor",
    );
    return undefined;
  }
  const normalized = normalizeColor(color);
  if (normalized === null || normalized === undefined) return undefined;
  // normalizeColor returns 0xRRGGBBAA; move alpha first and keep the value signed like Android.
  return (normalized << 24) | (normalized >>> 8) | 0;
}

/**
 * Roku has no named system colors. Use an authored trailing fallback when it
 * is a valid color, and warn and draw transparently otherwise.
 */
export function PlatformColor(...names: (string | { fallback: string })[]): string {
  const options = names.at(-1);
  const fallback = typeof options === "object" ? options?.fallback : undefined;
  if (typeof fallback === "string" && normalizeColor(fallback) != null) return fallback;
  degraded(
    "C05_PLATFORM_COLOR",
    `PlatformColor(${names
      .filter((name) => typeof name === "string")
      .map((name) => JSON.stringify(name))
      .join(
        ", ",
      )}) found no available color; it draws as transparent. Supply a valid fallback color.`,
  );
  return "transparent";
}
