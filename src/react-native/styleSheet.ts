/// <reference path="../types/normalize-colors.d.ts" />
/// <reference path="../types/normalize-colors.d.ts" />
import type { LayoutStyle } from "../layout/flexLayout";
import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import normalizeColor from "@react-native/normalize-colors";

export type NativeStyle = LayoutStyle | readonly NativeStyle[] | null | undefined | false | "" | 0;
export function flattenStyle(style: NativeStyle): LayoutStyle | undefined {
  if (!style) return undefined;
  if (Array.isArray(style)) return Object.assign({}, ...style.map((item) => flattenStyle(item)));
  if (typeof style !== "object")
    throw new RokuHostError(
      "C05_STYLE",
      "Registered numeric styles require a style registry adapter",
    );
  return style as LayoutStyle;
}

export const StyleSheet = {
  setStyleAttributePreprocessor<T>(_property: string, _process: (value: T) => unknown): void {
    degraded(
      "C05_STYLE",
      "Roku computes styles using built-in converters; custom native preprocessors are ignored.",
    );
  },
  create<T extends Record<string, LayoutStyle>>(styles: T): T {
    return styles;
  },
  flatten: flattenStyle,
  compose(first: NativeStyle, second: NativeStyle): NativeStyle {
    return [first, second];
  },
  absoluteFill: Object.freeze({
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  }),
  absoluteFillObject: Object.freeze({
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  }),
  hairlineWidth: 1,
};

function describeColor(value: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : `of type ${typeof value}`;
}

export function rokuColor(value: unknown): string {
  let normalized: number | null = null;
  if (typeof value === "string") {
    if (/^0x[\da-f]{8}$/i.test(value)) return value;
    if (value === "transparent") return "0x00000000";
    if (value === "black") return "0x000000FF";
    if (value === "white") return "0xFFFFFFFF";
    // SceneGraph uses the same channel order as CSS hex. Keep these common
    // styles out of the general parser and its cache.
    const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(value)?.[1];
    if (hex !== undefined) {
      let channels = hex.toUpperCase();
      if (hex.length <= 4) {
        channels = "";
        for (const digit of hex) channels += digit.toUpperCase().repeat(2);
      }
      return `0x${channels}${channels.length === 6 ? "FF" : ""}`;
    }
    const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(value);
    normalized = rgb
      ? (Math.min(255, Number(rgb[1])) << 24) |
        (Math.min(255, Number(rgb[2])) << 16) |
        (Math.min(255, Number(rgb[3])) << 8) |
        255
      : normalizeColor(value);
  } else if (typeof value === "number") {
    normalized = normalizeColor(value);
  }
  if (normalized == null) {
    // React Native skips a color it cannot parse, so the property is unset.
    degraded(
      "C05_COLOR",
      `Color ${describeColor(value)} is not a color Roku can parse; it is drawn as transparent.`,
    );
    return "0x00000000";
  }
  return `0x${(normalized >>> 0).toString(16).padStart(8, "0").toUpperCase()}`;
}
