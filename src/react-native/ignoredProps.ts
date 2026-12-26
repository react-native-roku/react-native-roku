import { warnOnce } from "../host/degrade";
import type { LayoutStyle } from "../layout/flexLayout";

declare const __DEV__: boolean;

type Component = "ScrollView" | "Image" | "View" | "Text";
type Rule = readonly [string, string, (value: unknown) => boolean];

const enabled = (value: unknown) => value === true;
const positive = (value: unknown) => typeof value === "number" && value > 0;
const nonempty = (value: unknown) => Array.isArray(value) && value.length > 0;
const offset = (value: unknown) =>
  !!value && typeof value === "object" && Object.values(value).some((part) => !!part);
const shadow = "Use a border or a contrasting background to separate surfaces.";
const shadows: readonly Rule[] = [
  [
    "boxShadow",
    shadow,
    (value) => (typeof value === "string" ? !!value && value !== "none" : nonempty(value)),
  ],
  ["elevation", shadow, positive],
  ["shadowColor", shadow, (value) => !!value && value !== "transparent"],
  ["shadowOpacity", shadow, positive],
  ["shadowOffset", shadow, offset],
  ["shadowRadius", shadow, positive],
];
const ignored: Record<Component, readonly Rule[]> = {
  ScrollView: [
    ["stickyHeaderIndices", "Place fixed headers outside the ScrollView.", nonempty],
    ["contentOffset", "Call scrollTo after layout to set the initial position.", offset],
    ["pagingEnabled", "Use snapToInterval with the page size for focus scrolling.", enabled],
    [
      "maintainVisibleContentPosition",
      "Use FlatList to keep the visible item in place when inserting rows.",
      (value) => value != null && value !== false,
    ],
  ],
  Text: [["adjustsFontSizeToFit", "Choose a fontSize that fits or allow text to wrap.", enabled]],
  Image: [
    ["capInsets", "Provide artwork sized for the destination.", offset],
    ["blurRadius", "Provide a blurred source image.", positive],
    ["srcSet", "Choose a single image with source or src.", (value) => !!value],
  ],
  View: [],
};

/** Called with the flattened style so an overridden value stays silent. */
export function warnIgnoredProps(component: Component, props: object, style?: LayoutStyle): void {
  if (typeof __DEV__ === "undefined" || !__DEV__) return;
  if (component === "ScrollView" && ("renderItem" in props || "data" in props)) return;
  const report = (source: LayoutStyle, rules: readonly Rule[], prefix: string) => {
    for (const [name, alternative, matters] of rules) {
      if (source[name] == null || !matters(source[name])) continue;
      warnOnce(
        "ignored-" + name,
        "C03_IGNORED_PROP",
        `${component} ignores ${prefix}${name} on Roku. ${alternative}`,
      );
    }
  };
  report(props as LayoutStyle, ignored[component], "");
  if (style) report(style, shadows, "style.");
}
