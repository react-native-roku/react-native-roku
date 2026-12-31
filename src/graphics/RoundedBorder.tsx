import { degraded, warnOnce } from "../host/degrade";
import { createElement, useId, useState } from "react";
import { BitmapLayer } from "./BitmapLayer";
import { borderWidth, surfaceRadii } from "./surfaces";
import type { PaintElementProps } from "../renderer/sceneElements";
import type { LayoutStyle } from "../layout/flexLayout";
import type { Point } from "../vector/svgPath";
import { svgPixels } from "../vector/svgPixels";
import { rokuColor } from "../react-native/styleSheet";
import { useNativeHost } from "../react-native/nativeHostContext";
const edges = ["Top", "Right", "Bottom", "Left"] as const;
function rounded(
  x: number,
  y: number,
  width: number,
  height: number,
  radii: readonly (readonly [number, number])[],
): Point[] {
  const centers = [
    [x + width - radii[1][0], y + radii[1][1]],
    [x + width - radii[2][0], y + height - radii[2][1]],
    [x + radii[3][0], y + height - radii[3][1]],
    [x + radii[0][0], y + radii[0][1]],
  ];
  const order = [1, 2, 3, 0];
  const points = centers.flatMap(([cx, cy], i) =>
    Array.from({ length: 17 }, (_, n) => {
      const angle = ((-1 + i) * Math.PI) / 2 + (n * Math.PI) / 32,
        [rx, ry] = radii[order[i]];
      return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)] as Point;
    }),
  );
  return [...points, points[0]];
}
export function roundedBorderPixels(style: LayoutStyle, width: number, height: number) {
  const borders = sideWidths(style);
  const colors = sideColors(style, borders).filter((_, index) => borders[index] > 0);
  if (new Set(colors).size > 1)
    degraded(
      "C03_ROUNDED_BORDER",
      "A rounded border with sides of different colors is drawn in the color of its first side.",
      "C03_ROUNDED_BORDER:colors",
    );
  const radii = surfaceRadii(style, width, height),
    [top, right, bottom, left] = borders;
  const outer = rounded(
    0,
    0,
    width,
    height,
    radii.map((radius) => [radius, radius] as const),
  );
  const inner =
    width > left + right && height > top + bottom
      ? rounded(
          left,
          top,
          width - left - right,
          height - top - bottom,
          radii.map(
            (radius, index) =>
              [
                Math.max(0, radius - (index === 0 || index === 3 ? left : right)),
                Math.max(0, radius - (index < 2 ? top : bottom)),
              ] as const,
          ),
        ).reverse()
      : [];
  return svgPixels(Math.ceil(width), Math.ceil(height), [
    {
      paths: [outer, ...(inner.length ? [inner] : [])],
      fill: colors[0] ?? "transparent",
    },
  ]);
}
const sideWidths = (style: LayoutStyle) =>
  edges.map((edge) => borderWidth(style[`border${edge}Width`] ?? style.borderWidth ?? 0));
const sideColors = (style: LayoutStyle, widths: number[]) =>
  edges.map((edge, index) =>
    widths[index] > 0
      ? rokuColor(style[`border${edge}Color`] ?? style.borderColor ?? "black")
      : "0x00000000",
  );

/** True when two adjacent sides both have width and differ in colour (transparent
 * included): CSS joins them along the corner's diagonal, which separate edge
 * rectangles cannot draw. A coloured side between transparent ones is the
 * common CSS triangle. */
export function needsMiteredBorder(style: LayoutStyle): boolean {
  // With only a shared color, the ordinary edge rectangles always meet cleanly.
  if (
    style.borderTopColor == null &&
    style.borderRightColor == null &&
    style.borderBottomColor == null &&
    style.borderLeftColor == null
  )
    return false;
  const widths = sideWidths(style),
    colors = sideColors(style, widths);
  return edges.some((_, side) => {
    const next = (side + 1) % 4;
    return widths[side] > 0 && widths[next] > 0 && colors[side] !== colors[next];
  });
}

/** Square-cornered borders as four trapezoids, each side in its own colour and
 * mitred where it meets the next. A side without width or colour paints nothing. */
export function miteredBorderPixels(style: LayoutStyle, width: number, height: number) {
  const widths = sideWidths(style);
  const [top, right, bottom, left] = widths,
    colors = sideColors(style, widths);
  // Inner corners, clamped so oversized borders still meet inside the box.
  const innerLeft = Math.min(left, width),
    innerTop = Math.min(top, height),
    innerRight = Math.max(innerLeft, width - right),
    innerBottom = Math.max(innerTop, height - bottom);
  const sides: Point[][] = [
    [
      [0, 0],
      [width, 0],
      [innerRight, innerTop],
      [innerLeft, innerTop],
    ],
    [
      [width, 0],
      [width, height],
      [innerRight, innerBottom],
      [innerRight, innerTop],
    ],
    [
      [width, height],
      [0, height],
      [innerLeft, innerBottom],
      [innerRight, innerBottom],
    ],
    [
      [0, height],
      [0, 0],
      [innerLeft, innerTop],
      [innerLeft, innerBottom],
    ],
  ];
  return svgPixels(
    Math.ceil(width),
    Math.ceil(height),
    sides
      .map((points, side) => ({ points, side }))
      .filter(({ side }) => !colors[side].endsWith("00"))
      .map(({ points, side }) => ({ paths: [[...points, points[0]]], fill: colors[side] })),
  );
}

interface BorderProps {
  style: LayoutStyle;
  behindContent?: true;
}

export function RoundedBorder(props: BorderProps) {
  return createElement(BorderBitmap, { ...props, paint: roundedBorderPixels });
}

/** Square-cornered borders whose adjacent sides differ in colour. */
export function MiteredBorder(props: BorderProps) {
  return createElement(BorderBitmap, { ...props, paint: miteredBorderPixels });
}

function BorderBitmap({
  style,
  paint,
  behindContent,
}: BorderProps & {
  paint: (style: LayoutStyle, width: number, height: number) => Uint8Array;
}) {
  const host = useNativeHost();
  const id = useId(),
    [size, setSize] = useState<{ width: number; height: number }>();
  // Only resolved paint inputs belong in the bitmap key. An unrecognized
  // color object can contain cycles or a throwing toJSON method.
  const widths = sideWidths(style);
  const colors = sideColors(style, widths);
  if (!host.raster?.acquirePixels) {
    if (colors.every((color) => color.endsWith("00"))) return null;
    warnOnce(
      "border-without-bitmap",
      "C09_RASTER_PORT",
      "This border needs a bitmap provider for exact corners. Drawing straight sides instead.",
    );
    return edges.map((edge, index) =>
      colors[index].endsWith("00")
        ? null
        : createElement("rectangle", {
            key: edge,
            fields: { color: colors[index] },
            layout: { decoration: edge, behindContent, thickness: widths[index] },
          } satisfies PaintElementProps & { key: string }),
    );
  }
  return createElement<PaintElementProps>(
    "group",
    {
      layout: {
        id,
        decoration: "background",
        behindContent,
        onLayout(event: unknown) {
          const value = (
            event as {
              nativeEvent: { layout: { width: number; height: number } };
            }
          ).nativeEvent.layout;
          if (value.width > 0 && value.height > 0)
            setSize((previous) =>
              previous?.width === value.width && previous.height === value.height
                ? previous
                : { width: value.width, height: value.height },
            );
        },
      },
    },
    size
      ? createElement(BitmapLayer, {
          identity: JSON.stringify({
            size,
            widths,
            colors,
            radii:
              paint === roundedBorderPixels
                ? surfaceRadii(style, size.width, size.height)
                : undefined,
          }),
          width: Math.ceil(size.width),
          height: Math.ceil(size.height),
          pixels: () => paint(style, size.width, size.height),
        })
      : null,
  );
}
