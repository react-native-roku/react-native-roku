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
  const radii = cornerFields.map((field) => radius(style[field] ?? style.borderRadius ?? 0));
  const factor = Math.min(
    1,
    ...[
      [width, radii[0] + radii[1]],
      [width, radii[2] + radii[3]],
      [height, radii[0] + radii[3]],
      [height, radii[1] + radii[2]],
    ].map(([limit, sum]) => (sum ? limit / sum : 1)),
  );
  return radii.map((radius) => radius * Math.max(0, factor)) as [number, number, number, number];
}

/** A single alpha surface clips the entire subtree in SceneGraph. */
export function roundedMask(
  style: LayoutStyle,
  width: number,
  height: number,
  display?: { readonly scale: number; readonly width: number; readonly height: number },
) {
  const scale = display?.scale ?? 1;
  const extent = display ? Math.round : Math.ceil;
  const drawWidth = display ? Math.max(1, extent(width * scale)) : width;
  const drawHeight = display ? Math.max(1, extent(height * scale)) : height;
  const radii = surfaceRadii(style, width, height).map((radius) =>
    display ? Math.round(radius * scale * 8) / 8 : radius,
  );
  const bitmapWidth = Math.max(1, Math.min(2048, display?.width ?? 2048, extent(drawWidth)));
  const bitmapHeight = Math.max(1, Math.min(2048, display?.height ?? 2048, extent(drawHeight)));
  const corners = (set: (row: number, column: number, alpha: number) => void) => {
    const stepX = drawWidth / bitmapWidth,
      stepY = drawHeight / bitmapHeight;
    const aa = Math.hypot(stepX, stepY) / 2;
    radii.forEach((radius, corner) => {
      if (!radius || !aa) return;
      const right = corner === 1 || corner === 2;
      const bottom = corner >= 2;
      for (let y = 0; y < Math.min(bitmapHeight, Math.ceil(radius / stepY)); y++) {
        for (let x = 0; x < Math.min(bitmapWidth, Math.ceil(radius / stepX)); x++) {
          const edgeX = radius - (x + 0.5) * stepX;
          const edgeY = radius - (y + 0.5) * stepY;
          if (edgeX <= 0 || edgeY <= 0) continue;
          const coverage = (radius - Math.hypot(edgeX, edgeY) + aa) / (2 * aa);
          const row = bottom ? bitmapHeight - y - 1 : y;
          const column = right ? bitmapWidth - x - 1 : x;
          if (coverage < 1) set(row, column, Math.round(255 * Math.max(0, coverage)));
        }
      }
    });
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
/**
 * The border width a rounded surface insets, and whether the four sides differ
 * in width or color. Sides that differ are drawn by `RoundedBorder`; the inset
 * then uses `borderWidth`, the closest uniform value.
 */
export function roundedBorder(style: LayoutStyle): { width: number; asymmetric: boolean } {
  const width = borderWidth(style.borderWidth ?? 0);
  const asymmetric = ["Top", "Right", "Bottom", "Left"].some(
    (edge) =>
      borderWidth(style[`border${edge}Width`] ?? width) !== width ||
      (style[`border${edge}Color`] != null && style[`border${edge}Color`] !== style.borderColor),
  );
  return { width, asymmetric };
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
