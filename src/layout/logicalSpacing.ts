import { degraded, warnOnce } from "../host/degrade";
import type { LayoutStyle } from "./flexLayout";

const aliases = [
  ["Inline", "Horizontal"],
  ["InlineStart", "Start"],
  ["InlineEnd", "End"],
  ["Block", "Vertical"],
  ["BlockStart", "Top", true],
  ["BlockEnd", "Bottom", true],
] as const;
const families = ["margin", "padding"] as const;
export const LOGICAL_SPACING_KEYS = new Set(
  families.flatMap((family) => aliases.map(([logical]) => family + logical)),
);
export const LOGICAL_SPACING_SUFFIXES = aliases.map(([logical]) => logical);

const decimalPercent = /^-?\d+(?:\.\d+)?%$/;

export function resolveYogaStyle(style: LayoutStyle): LayoutStyle {
  let resolved: Record<string, unknown> | undefined;
  let aliases = false;
  for (const key in style) {
    const value = style[key];
    const invalid =
      typeof value === "number"
        ? !Number.isFinite(value)
        : typeof value === "string" &&
          (value === "NaN%" ||
            value === "Infinity%" ||
            value === "+Infinity%" ||
            value === "-Infinity%" ||
            (value.length > 309 &&
              decimalPercent.test(value) &&
              !Number.isFinite(Number.parseFloat(value))));
    if (invalid) {
      resolved ??= { ...style };
      delete resolved[key];
    } else if (!aliases && LOGICAL_SPACING_KEYS.has(key)) {
      aliases = true;
    }
  }
  if (resolved)
    degraded(
      "C03_LAYOUT_VALUE",
      "Nonfinite style values are ignored. The remaining layout styles still apply.",
      "nonfinite-style",
    );
  if (style.position === "static") {
    (resolved ??= { ...style }).position = "relative";
    degraded(
      "C03_LAYOUT_VALUE",
      "position: static uses relative positioning on Roku.",
      "position-static",
    );
  }
  if (style.display === "contents") {
    (resolved ??= { ...style }).display = "flex";
    degraded(
      "C03_LAYOUT_VALUE",
      "display: contents uses flex on Roku. The wrapper keeps its layout box.",
      "display-contents",
    );
  }
  const result = resolved ?? style;
  return aliases ? resolveYogaSpacingAliases(result) : result;
}

/** Match React Native's Yoga aliases, including the priority of explicit top and bottom. */
function resolveYogaSpacingAliases(style: LayoutStyle): LayoutStyle {
  const resolved = { ...style };
  for (const family of families) {
    for (const [logical, edge, onlyIfUnset] of aliases) {
      const value = style[family + logical];
      const target = family + edge;
      if (value == null || (onlyIfUnset && style[target] != null)) continue;
      if (value === "auto" && family === "padding") {
        warnOnce(
          "logical-padding-auto",
          "C03_LAYOUT_VALUE",
          "Logical padding cannot use auto. The remaining padding styles still apply.",
        );
        continue;
      }
      resolved[target] = value;
    }
  }
  return resolved;
}
