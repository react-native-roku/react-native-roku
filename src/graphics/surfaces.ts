import { degraded } from "../host/degrade";
import type { LayoutStyle } from "../layout/flexLayout";
import type { TextureBounds } from "./textureBounds";
export interface NativeGraphics {
  /** Actual firmware UI pixel size, independent of the app's logical layout viewport. */
  readonly textureBounds?: TextureBounds;
  readonly effects: boolean;
  readonly animatedImage?: boolean;
  /** The standalone hosts provide a bounded bitmap transport for composed masks. */
  readonly composedMasks?: boolean;
  /** Four alpha corner rasters in TL, TR, BR, BL order, generated from the same circle geometry. */
  readonly cornerMasks?: readonly [string, string, string, string];
}
const cornerFields = [
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
] as const;

function radius(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(Math.fround(value)) && value >= 0) return value;
  // React Native resolves percentages separately along each axis. The Roku
  // effect and the bitmap clip share a single circular radius per corner.
  if (typeof value === "string" && value.endsWith("%")) {
    if (/^[+-]?(?:0+(?:\.0*)?|\.0+)%$/.test(value)) return 0;
    degraded(
      "C03_ROUNDED_SURFACE",
      "Roku uses square corners for percentage radii. For a circle, use a square View and set borderRadius to half its width in points.",
      "percentage-radius",
    );
    return 0;
  }
  degraded(
    "C03_ROUNDED_SURFACE",
    "Using square corners for invalid corner radii. Use nonnegative point values.",
    "invalid-radius",
  );
  return 0;
}

export function borderWidth(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(Math.fround(value)) && value >= 0) return value;
  degraded("C03_BORDER", "Invalid border widths are treated as 0. Use nonnegative point values.");
  return 0;
}

export function hasLogicalCorners(style: LayoutStyle): boolean {
  return (
    style.borderTopStartRadius != null ||
    style.borderTopEndRadius != null ||
    style.borderBottomStartRadius != null ||
    style.borderBottomEndRadius != null ||
    style.borderStartStartRadius != null ||
    style.borderStartEndRadius != null ||
    style.borderEndStartRadius != null ||
    style.borderEndEndRadius != null
  );
}

// Yoga consumes logical widths, but SceneGraph paints physical rectangles.
// Resolve both here so a border reserves space on the side where it appears.
function physicalEdges(style: LayoutStyle): LayoutStyle {
  if (
    style.borderStartWidth == null &&
    style.borderEndWidth == null &&
    style.borderStartColor == null &&
    style.borderEndColor == null &&
    style.borderBlockColor == null &&
    style.borderBlockStartColor == null &&
    style.borderBlockEndColor == null &&
    !hasLogicalCorners(style)
  )
    return style;
  const result = { ...style };
  const left = style.direction === "rtl" ? "End" : "Start";
  for (const logical of ["Start", "End"]) {
    const side = logical === left ? "Left" : "Right";
    const width = "border" + logical + "Width";
    const color = "border" + logical + "Color";
    if (style[width] != null) result["border" + side + "Width"] = style[width];
    if (style[color] != null) result["border" + side + "Color"] ??= style[color];
    // Physical corners win, then top/bottom aliases, then block start/end.
    const top = style[`borderTop${logical}Radius`] ?? style[`borderStart${logical}Radius`];
    const bottom = style[`borderBottom${logical}Radius`] ?? style[`borderEnd${logical}Radius`];
    if (top != null) result[`borderTop${side}Radius`] ??= top;
    if (bottom != null) result[`borderBottom${side}Radius`] ??= bottom;
    delete result[`borderTop${logical}Radius`];
    delete result[`borderBottom${logical}Radius`];
    delete result[`borderStart${logical}Radius`];
    delete result[`borderEnd${logical}Radius`];
    delete result[width];
    delete result[color];
  }
  const top = style.borderBlockStartColor ?? style.borderBlockColor;
  const bottom = style.borderBlockEndColor ?? style.borderBlockColor;
  if (top != null) result.borderTopColor = top;
  if (bottom != null) result.borderBottomColor = bottom;
  delete result.borderBlockColor;
  delete result.borderBlockStartColor;
  delete result.borderBlockEndColor;
  return result;
}

/** Keep invalid overrides at zero in Yoga as well as in the paint and mask paths. */
export function normalizeBorders(style: LayoutStyle): LayoutStyle {
  style = physicalEdges(style);
  let normalized: Record<string, unknown> | undefined;
  for (const key in style) {
    if (!key.startsWith("border")) continue;
    const value = style[key];
    if (
      value == null ||
      (typeof value === "number" && value >= 0 && Number.isFinite(Math.fround(value)))
    )
      continue;
    if (key.endsWith("Width")) (normalized ??= { ...style })[key] = borderWidth(value);
    else if (key.endsWith("Radius")) (normalized ??= { ...style })[key] = radius(value);
  }
  return normalized ?? style;
}

export function hasRoundedCorners(style: LayoutStyle): boolean {
  if (
    style.borderTopLeftRadius == null &&
    style.borderTopRightRadius == null &&
    style.borderBottomRightRadius == null &&
    style.borderBottomLeftRadius == null
  ) {
    const value = style.borderRadius;
    return value != null && radius(value) > 0;
  }
  // Check all overrides so a bad later corner still triggers strict mode.
  let rounded = false;
  for (const field of cornerFields) {
    const value = style[field] ?? style.borderRadius;
    if (value != null && radius(value) > 0) rounded = true;
  }
  return rounded;
}
/** Whether a rounded surface has neither a fill nor a border, from its native
 * colors. A frame holds about 250 rounded Rectangles on OS 16. Past that the
 * Roku turns everything drawn earlier in the frame black, and a Rectangle that
 * paints nothing counts like any other unless it is not visible. */
export function paintsNothing(fill: string, border: number, borderColor: string): boolean {
  return fill.endsWith("00") && (border === 0 || borderColor.endsWith("00"));
}
export function surfaceRadii(
  style: LayoutStyle,
  width: number,
  height: number,
): [number, number, number, number] {
  const tl = radius(style.borderTopLeftRadius ?? style.borderRadius ?? 0);
  const tr = radius(style.borderTopRightRadius ?? style.borderRadius ?? 0);
  const br = radius(style.borderBottomRightRadius ?? style.borderRadius ?? 0);
  const bl = radius(style.borderBottomLeftRadius ?? style.borderRadius ?? 0);
  // All four edges constrain the same scale. A square edge imposes no limit.
  const factor = Math.max(
    0,
    Math.min(
      1,
      tl + tr ? width / (tl + tr) : 1,
      br + bl ? width / (br + bl) : 1,
      tl + bl ? height / (tl + bl) : 1,
      tr + br ? height / (tr + br) : 1,
    ),
  );
  return [tl * factor, tr * factor, br * factor, bl * factor];
}

type MaskDisplay = TextureBounds & { readonly scale: number };

/** A single alpha surface clips the entire subtree in SceneGraph. */
export function roundedMask(
  style: LayoutStyle,
  width: number,
  height: number,
  display?: MaskDisplay,
) {
  return roundedMaskFromRadii(surfaceRadii(style, width, height), width, height, display);
}

export function roundedMaskFromRadii(
  resolved: readonly [number, number, number, number],
  width: number,
  height: number,
  display?: MaskDisplay,
) {
  const scale = display?.scale ?? 1;
  const extent = display ? Math.round : Math.ceil;
  const drawWidth = display ? Math.max(1, extent(width * scale)) : width;
  const drawHeight = display ? Math.max(1, extent(height * scale)) : height;
  const radii = display ? resolved.map((radius) => Math.round(radius * scale * 8) / 8) : resolved;
  const bitmapWidth = Math.max(1, Math.min(2048, display?.width ?? 2048, extent(drawWidth)));
  const bitmapHeight = Math.max(1, Math.min(2048, display?.height ?? 2048, extent(drawHeight)));
  const corners = (set: (row: number, column: number, alpha: number) => void) => {
    const stepX = drawWidth / bitmapWidth,
      stepY = drawHeight / bitmapHeight;
    const aa = Math.hypot(stepX, stepY) / 2;
    const uniform = radii[0] === radii[1] && radii[0] === radii[2] && radii[0] === radii[3];
    // Equal corners share coverage even when the bitmap scales differently
    // on each axis. Reflect the sampled pixel, not its logical coordinates.
    for (let corner = 0; corner < (uniform ? 1 : 4); corner++) {
      const radius = radii[corner];
      if (!radius || !aa) continue;
      const right = corner === 1 || corner === 2;
      const bottom = corner >= 2;
      const rows = Math.min(bitmapHeight, Math.ceil(radius / stepY));
      const columns = Math.min(bitmapWidth, Math.ceil(radius / stepX));
      for (let y = 0; y < rows; y++) {
        const edgeY = radius - (y + 0.5) * stepY;
        if (edgeY <= 0) break;
        const row = bottom ? bitmapHeight - y - 1 : y;
        for (let x = 0; x < columns; x++) {
          const edgeX = radius - (x + 0.5) * stepX;
          if (edgeX <= 0) break;
          const coverage = (radius - Math.hypot(edgeX, edgeY) + aa) / (2 * aa);
          // Everything closer to the center on this row is also opaque.
          if (coverage >= 1) break;
          const alpha = Math.round(255 * Math.max(0, coverage));
          set(row, right ? bitmapWidth - x - 1 : x, alpha);
          if (uniform) {
            set(y, bitmapWidth - x - 1, alpha);
            set(bitmapHeight - y - 1, x, alpha);
            set(bitmapHeight - y - 1, bitmapWidth - x - 1, alpha);
          }
        }
      }
    }
  };
  return {
    key: display
      ? `rounded-mask-display:${drawWidth}:${drawHeight}:${bitmapWidth}:${bitmapHeight}:${radii.join(",")}`
      : `rounded-mask:${width}:${height}:${radii.join(",")}`,
    width: bitmapWidth,
    height: bitmapHeight,
    pixels() {
      const values = new Uint8Array(bitmapWidth * bitmapHeight * 4).fill(255);
      corners((row, column, alpha) => {
        const index = (row * bitmapWidth + column) * 4 + 3;
        values[index] = Math.min(values[index], alpha);
      });
      return values;
    },
    // Palette overhead exceeds the potential saving on a small mask. Generic
    // pixel producers continue to use the existing RGBA path.
    ...(bitmapWidth * bitmapHeight >= 1024
      ? {
          roundedMaskScanlines() {
            const stride = bitmapWidth + 1;
            const scanlines = new Uint8Array(stride * bitmapHeight);
            corners((row, column, alpha) => {
              const index = row * stride + 1 + column;
              scanlines[index] = Math.max(scanlines[index], 255 - alpha);
            });
            return scanlines;
          },
        }
      : {}),
  };
}
const borderSides = [
  ["borderTopWidth", "borderTopColor"],
  ["borderRightWidth", "borderRightColor"],
  ["borderBottomWidth", "borderBottomColor"],
  ["borderLeftWidth", "borderLeftColor"],
] as const;

/**
 * The border width a rounded surface insets, and whether the four sides differ
 * in width or color. Sides that differ are drawn by `RoundedBorder`; the inset
 * then uses `borderWidth`, the closest uniform value.
 */
export function roundedBorder(style: LayoutStyle): { width: number; asymmetric: boolean } {
  const width = borderWidth(style.borderWidth ?? 0);
  for (const [widthKey, colorKey] of borderSides) {
    const side = style[widthKey];
    if (side != null && borderWidth(side) !== width) return { width, asymmetric: true };
    const color = style[colorKey];
    if (color != null && color !== style.borderColor) return { width, asymmetric: true };
  }
  return { width, asymmetric: false };
}
/** `roundedBorder(style).width`, saying once in development that differing sides are not inset exactly. */
export function insetBorder(style: LayoutStyle): number {
  const { width, asymmetric } = roundedBorder(style);
  if (asymmetric)
    degraded(
      "C03_ROUNDED_BORDER",
      "Sides of a rounded border differ; this surface insets its content by borderWidth.",
    );
  return width;
}
