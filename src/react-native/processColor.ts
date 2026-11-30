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
 * Roku has no named system colors, so this says once in development that the
 * names mean nothing here and returns "transparent", which every color prop
 * accepts. Apps normally reach it through Platform.select for another platform.
 */
export function PlatformColor(..._names: string[]): string {
  degraded(
    "C05_PLATFORM_COLOR",
    `PlatformColor(${_names.map((name) => JSON.stringify(name)).join(", ")}) names a color Roku does not have; it draws as transparent. Use a color string or number.`,
  );
  return "transparent";
}
