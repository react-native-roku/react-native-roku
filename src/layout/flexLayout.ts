import { yogaAspectRatio } from "./aspectRatio";
import Yoga from "./yoga";
import { RokuHostError } from "../scene/sceneGraph.types";
import { degraded } from "../host/degrade";
import { LOGICAL_SPACING_KEYS, resolveYogaStyle } from "./logicalSpacing";
export type LayoutStyle = Readonly<Record<string, unknown>>;
export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
const DIMENSIONS = [
  ["width", "setWidth", "setWidthPercent"],
  ["height", "setHeight", "setHeightPercent"],
  ["minWidth", "setMinWidth", "setMinWidthPercent"],
  ["minHeight", "setMinHeight", "setMinHeightPercent"],
  ["maxWidth", "setMaxWidth", "setMaxWidthPercent"],
  ["maxHeight", "setMaxHeight", "setMaxHeightPercent"],
  ["flexBasis", "setFlexBasis", "setFlexBasisPercent"],
] as const;
const EDGES = {
  Left: Yoga.EDGE_LEFT,
  Top: Yoga.EDGE_TOP,
  Right: Yoga.EDGE_RIGHT,
  Bottom: Yoga.EDGE_BOTTOM,
  Start: Yoga.EDGE_START,
  End: Yoga.EDGE_END,
  Horizontal: Yoga.EDGE_HORIZONTAL,
  Vertical: Yoga.EDGE_VERTICAL,
  "": Yoga.EDGE_ALL,
} as const;
const points = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/** Both writers must clear a rejected value, including on a reused Yoga node. */
export function dimension(
  value: unknown,
  name: string,
  signed = false,
): number | string | undefined {
  if (typeof value === "number" && Number.isFinite(Math.fround(value))) {
    if (signed || value >= 0) return value;
  } else if (typeof value === "string") {
    if (
      value === "auto" &&
      (name === "width" || name === "height" || name === "flexBasis" || name.startsWith("margin"))
    )
      return value;
    // React Native parses the same CSS number before a percent sign or on its own.
    const percent = value.endsWith("%");
    const token = percent ? value.slice(0, -1) : value.trim();
    if (!points.test(token)) return ignoredLength(name);
    const number = Number(token);
    if (!Number.isFinite(Math.fround(number))) return ignoredLength(name);
    if (signed || number >= 0) {
      if (percent) return value;
      degraded("C03_LAYOUT_VALUE", `${name} is a numeric string. Using points.`, "string-points");
      return number;
    }
  } else return ignoredLength(name);
  degraded("C03_LAYOUT_VALUE", `Negative ${name} is treated as 0.`, "negative-size");
  return 0;
}

function ignoredLength(name: string): undefined {
  degraded(
    "C03_LAYOUT_VALUE",
    `Ignoring unsupported ${name}. Use points or a percentage.`,
    "unsupported-length",
  );
  return undefined;
}

export function numeric(value: unknown, name: string): number {
  if (typeof value === "number" && Number.isFinite(Math.fround(value))) return value;
  if (
    typeof value === "string" &&
    points.test(value.trim()) &&
    Number.isFinite(Math.fround(Number(value)))
  ) {
    degraded("C03_LAYOUT_VALUE", `Reading ${name} as a number.`, "string-number");
    return Number(value);
  }
  degraded("C03_LAYOUT_VALUE", `Ignoring an invalid ${name}.`, "unsupported-number");
  return NaN;
}

export function enumValue(
  values: Record<string, number>,
  value: unknown,
  name: string,
  fallback: number,
): number {
  if (typeof value === "string" && typeof values[value] === "number") return values[value];
  if (name === "alignContent" && value === "space-evenly") {
    degraded(
      "C03_LAYOUT_VALUE",
      "Yoga 2 uses space-around for alignContent: space-evenly.",
      "align-content-evenly",
    );
    return Yoga.ALIGN_SPACE_AROUND;
  }
  degraded("C03_LAYOUT_VALUE", `Using the default for unsupported ${name}.`, "enum-" + name);
  return fallback;
}

export function layoutAspectRatio(value: unknown): number {
  if (value == null || value === "auto") return NaN;
  try {
    const ratio = yogaAspectRatio(value);
    // Yoga divides by this value after converting it to single precision.
    const native = Math.fround(ratio);
    if (native > 0 && Number.isFinite(native)) return ratio;
  } catch (error) {
    if (!(error instanceof RokuHostError) || error.code !== "C03_LAYOUT_VALUE") throw error;
  }
  degraded("C03_LAYOUT_VALUE", "Ignoring an invalid aspectRatio.", "aspect-ratio");
  return NaN;
}

// Old Yoga lets its start/end fallback to EDGE_ALL mask an explicit side.
// In Yoga edge order, resolve the first usable value for each side.
export const POSITION_EDGES = [
  ["left", "insetInline", "inset"],
  ["top", "insetBlockStart", "insetBlock", "inset"],
  ["right", "insetInline", "inset"],
  ["bottom", "insetBlockEnd", "insetBlock", "inset"],
  ["insetInlineStart", "start"],
  ["insetInlineEnd", "end"],
] as const;

export function positionLength(style: LayoutStyle, keys: readonly string[]) {
  for (const key of keys) {
    if (style[key] == null) continue;
    const length = dimension(style[key], key, true);
    if (length !== undefined) return length;
  }
}

/** A default image size must leave room for Yoga to stretch between opposing edges. */
export function absoluteFillAxes(style: LayoutStyle) {
  const resolved = resolveYogaStyle(style);
  const set = (edge: number) => positionLength(resolved, POSITION_EDGES[edge]) !== undefined;
  // Both layout engines give Yoga a left-to-right containing block.
  return {
    width:
      (set(Yoga.EDGE_START) || set(Yoga.EDGE_LEFT)) && (set(Yoga.EDGE_END) || set(Yoga.EDGE_RIGHT)),
    height: set(Yoga.EDGE_TOP) && set(Yoga.EDGE_BOTTOM),
  };
}

export function gapValue(value: unknown, name: string, shorthand?: unknown): number {
  if (value == null) return shorthand == null ? 0 : gapValue(shorthand, "gap");
  if (typeof value === "string" && value.endsWith("%") && points.test(value.slice(0, -1))) {
    degraded(
      "C03_GAP",
      "Yoga 2 supports point gutters only. Percentage gaps are treated as 0.",
      "percentage-gap",
    );
    return 0;
  }
  const gap = numeric(value, name);
  if (Number.isNaN(gap)) return shorthand == null ? 0 : gapValue(shorthand, "gap");
  if (gap < 0) {
    // Yoga treats a negative gap as none, as React Native does.
    degraded(
      "C03_GAP",
      `A negative ${name} (${gap}) is not supported by Yoga; it is treated as 0.`,
    );
    return 0;
  }
  return gap;
}

/** Every style key that {@link applyStyle} reads. Other keys
 * (paint, transforms, text styling) never change a Yoga node. */
export const YOGA_STYLE_KEYS: ReadonlySet<string> = new Set([
  ...DIMENSIONS.map(([name]) => name),
  ...LOGICAL_SPACING_KEYS,
  ...Object.keys(EDGES).flatMap((suffix) => [
    `margin${suffix}`,
    `padding${suffix}`,
    `border${suffix}Width`,
  ]),
  ...["flexDirection", "flex", "flexGrow", "flexShrink", "aspectRatio", "alignItems"],
  ...["alignSelf", "alignContent", "justifyContent", "flexWrap", "position", "display"],
  ...["overflow", "left", "right", "top", "bottom", "inset", "insetInline", "insetBlock"],
  ...["insetBlockStart", "insetBlockEnd", "insetInlineStart", "insetInlineEnd", "start", "end"],
  ...["gap", "rowGap", "columnGap"],
]);

/** Keys that only affect painting. Text measurement depends on every other text style. */
export const PAINT_STYLE_KEYS: ReadonlySet<string> = new Set([
  "opacity",
  "color",
  "backgroundColor",
  "borderColor",
  "borderTopColor",
  "borderRightColor",
  "borderBottomColor",
  "borderLeftColor",
  "borderStartColor",
  "borderEndColor",
  "transform",
  "transformOrigin",
  "zIndex",
  "pointerEvents",
  "textDecorationLine",
  "textDecorationColor",
  "textDecorationStyle",
]);
