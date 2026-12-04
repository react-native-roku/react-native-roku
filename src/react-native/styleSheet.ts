/// <reference path="../types/normalize-colors.d.ts" />
/// <reference path="../types/normalize-colors.d.ts" />
import type { LayoutStyle } from "../layout/flexLayout";
import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import normalizeColor from "@react-native/normalize-colors";

declare const __RNR_EXPERIMENT_DIRECT_COMMIT__: boolean;

// The direct root uses this provenance only when an app requests a native
// refresh. It distinguishes styles that borrow app values from generated paint.
export const authoredStyles = /*#__PURE__*/ new WeakSet<LayoutStyle>();

export type NativeStyle = LayoutStyle | readonly NativeStyle[] | null | undefined | false | "" | 0;
export function flattenStyle(style: NativeStyle): LayoutStyle | undefined {
  if (!style) return undefined;
  if (typeof style !== "object")
    throw new RokuHostError(
      "C05_STYLE",
      "Registered numeric styles require a style registry adapter",
    );
  const result = Array.isArray(style)
    ? Object.assign({}, ...style.map((item) => flattenStyle(item)))
    : (style as LayoutStyle);
  RNR_DIRECT: if (
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ === "undefined" ||
    __RNR_EXPERIMENT_DIRECT_COMMIT__
  )
    authoredStyles.add(result);
  return result;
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
  if (typeof value === "string" && /^0x[\da-f]{8}$/i.test(value)) return value;
  const normalized =
    typeof value === "string" || typeof value === "number" ? normalizeColor(value) : null;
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
