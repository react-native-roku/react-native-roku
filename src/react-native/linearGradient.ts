import { createElement, forwardRef, Fragment } from "react";
import { background, SurfaceClip, useElement, type NativeElementProps } from "./primitives";
import { useNativeHost } from "./nativeHostContext";
import type { NativeViewHandle } from "./nativeViewHandle";
import { hasRoundedCorners, insetBorder } from "../graphics/surfaces";
import { rokuColor } from "./styleSheet";
import { degraded } from "../host/degrade";
export interface LinearGradientProps extends NativeElementProps {
  readonly colors: readonly unknown[];
  readonly locations?: readonly number[];
  readonly start?: { x: number; y: number };
  readonly end?: { x: number; y: number };
  readonly dither?: boolean;
}
/** What the native Effect can draw: 2 to 8 colors with one stop each. */
function gradientPlan(
  colors: readonly unknown[],
  locations: readonly number[] | undefined,
): { colors: string[]; locations: number[] } {
  let converted = colors.map(rokuColor);
  let stops: number[] | undefined =
    locations && locations.length === colors.length ? [...locations] : undefined;
  if (locations && !stops)
    degraded(
      "C03_GRADIENT",
      "A gradient needs one location for each color; the stops are spread evenly instead.",
      "C03_GRADIENT:locations",
    );
  stops ??= converted.map((_, index) =>
    converted.length > 1 ? index / (converted.length - 1) : 0,
  );
  if (converted.length > 8) {
    degraded(
      "C03_GRADIENT",
      "The native Effect draws at most 8 colors; this gradient keeps 8 of its colors, evenly chosen.",
      "C03_GRADIENT:colors",
    );
    const picks = Array.from({ length: 8 }, (_, index) =>
      Math.round((index * (converted.length - 1)) / 7),
    );
    const all = stops;
    converted = picks.map((index) => converted[index]);
    stops = picks.map((index) => all[index]);
  }
  return { colors: converted, locations: stops };
}
/** The channel-wise average of 0xRRGGBBAA colors, the stand-in for a gradient Roku cannot draw. */
function averageColor(colors: readonly string[]): string {
  const sums = [0, 0, 0, 0];
  for (const color of colors)
    for (let channel = 0; channel < 4; channel++)
      sums[channel] += Number.parseInt(color.slice(2 + channel * 2, 4 + channel * 2), 16);
  return `0x${sums
    .map((sum) =>
      Math.round(sum / colors.length)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase()}`;
}
export const LinearGradient = forwardRef<NativeViewHandle, LinearGradientProps>((props, ref) => {
  const host = useNativeHost(),
    element = useElement(props, ref);
  if (props.dither === false)
    degraded(
      "C03_GRADIENT_DITHER",
      "The native Effect does not expose a dither switch; dither={false} is ignored.",
    );
  const plan = gradientPlan(props.colors, props.locations);
  const solid = !host.graphics?.effects || plan.colors.length < 2;
  if (!host.graphics?.effects)
    degraded(
      "C03_GRADIENT",
      "Gradients need the OS 16 OpenGL Effect capability, which this device lacks; the view is filled with the average of the gradient's colors.",
      "C03_GRADIENT:capability",
    );
  const border = insetBorder(element.style),
    rounded = hasRoundedCorners(element.style);
  return createElement(
    "group",
    { fields: element.fields, layout: element.layout },
    createElement(
      Fragment,
      { key: "base" },
      element.style.backgroundColor == null
        ? null
        : background(
            {
              ...element.style,
              borderWidth: 0,
              borderTopWidth: 0,
              borderRightWidth: 0,
              borderBottomWidth: 0,
              borderLeftWidth: 0,
            },
            host.graphics,
          ),
    ),
    solid
      ? plan.colors.length
        ? createElement("rectangle", {
            key: "solid",
            fields: { color: averageColor(plan.colors) },
            layout: { decoration: "background" },
          })
        : null
      : createElement(
          "rectangle",
          {
            // The native Effect composites its stops over the Rectangle color.
            fields: { color: "0x00000000" },
            layout: { decoration: "background" },
          },
          createElement("effect", {
            fields: {
              borderWidth: 0,
              gradientStyle: "linear",
              gradientColors: plan.colors,
            },
            layout: {
              resource: true,
              radiusStyle: element.style,
              insetBorder: 0,
              gradient: {
                start: props.start ?? { x: 0.5, y: 0 },
                end: props.end ?? { x: 0.5, y: 1 },
                locations: plan.locations,
              },
            },
          }),
        ),
    border
      ? createElement(
          Fragment,
          { key: "border" },
          ...background({ ...element.style, backgroundColor: undefined }, host.graphics),
        )
      : null,
    rounded && element.style.overflow === "hidden"
      ? createElement(SurfaceClip, { style: element.style }, props.children)
      : props.children,
  );
});
LinearGradient.displayName = "RokuLinearGradient";
