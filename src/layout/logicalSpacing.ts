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

/** Match React Native's Yoga aliases, including the priority of explicit top and bottom. */
export function withYogaSpacingAliases(style: LayoutStyle): LayoutStyle {
  let usesAliases = false;
  for (const key in style) {
    if (LOGICAL_SPACING_KEYS.has(key)) {
      usesAliases = true;
      break;
    }
  }
  if (!usesAliases) return style;

  const resolved = { ...style };
  for (const family of families) {
    for (const [logical, edge, onlyIfUnset] of aliases) {
      const value = style[family + logical];
      const target = family + edge;
      if (value != null && (!onlyIfUnset || style[target] == null)) resolved[target] = value;
    }
  }
  return resolved;
}
