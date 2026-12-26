import normalizeColor from "@react-native/normalize-colors";
import { warnOnce } from "../host/degrade";
import type { LayoutStyle } from "../layout/flexLayout";

declare const __DEV__: boolean;

type Component = "ScrollView" | "Image" | "View" | "Text" | "TextInput" | "Pressable";
type Rule = readonly [string, string, (value: unknown) => boolean];

const enabled = (value: unknown) => value === true;
const ref = (value: unknown) =>
  typeof value === "function" || (value != null && typeof value === "object" && "current" in value);
const callback = (value: unknown) => typeof value === "function";
const positive = (value: unknown) => typeof value === "number" && value > 0;
const nonempty = (value: unknown) => Array.isArray(value) && value.length > 0;
function hasContent(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasContent);
  return value != null && value !== "" && typeof value !== "boolean";
}
const offset = (value: unknown) =>
  !!value && typeof value === "object" && Object.values(value).some((part) => !!part);
const shadow = "Use a border or a contrasting background to separate surfaces.";
const submit = "OK submits and closes the dialog. Handle the result in onSubmitEditing.";
const keyLabel = "The keyboard owns its key labels. Put the action in the field's label.";
function visibleColor(value: unknown) {
  if (value == null) return true;
  if (typeof value === "string" && /^0x[\da-f]{8}$/i.test(value)) return !value.endsWith("00");
  if (typeof value !== "string" && typeof value !== "number") return false;
  return ((normalizeColor(value) ?? 0) & 255) !== 0;
}
function visibleBoxShadow(value: unknown): boolean {
  if (typeof value !== "string")
    return Array.isArray(value) && value.some((entry) => entry && visibleColor(entry.color));
  // Collapse color functions before splitting the list. Their own commas
  // separate channels, not shadows. An omitted color defaults to black.
  const input = value.toLowerCase();
  const list = input.replace(/(?:rgba?|hsla?)\([^()]*\)|#[\da-f]+/g, (color) => {
    const parsed = normalizeColor(color);
    return parsed != null && (parsed & 255) === 0 ? "transparent" : "black";
  });
  return list.split(",").some((part) => {
    const layer = part.trim();
    return !!layer && layer !== "none" && !/\btransparent\b/.test(layer);
  });
}
const independentShadows: readonly Rule[] = [
  ["boxShadow", shadow, visibleBoxShadow],
  ["elevation", shadow, positive],
];
const shadowColor: readonly Rule[] = [["shadowColor", shadow, visibleColor]];
const decoration: readonly Rule[] = [
  [
    "textDecorationLine",
    "Use a contrasting color or a separate View for a line under the text.",
    (value) =>
      value === "underline" || value === "line-through" || value === "underline line-through",
  ],
];
const outline: readonly Rule[] = [
  [
    "outlineWidth",
    "Reserve a border on the View and change its borderColor to show focus.",
    positive,
  ],
];
const layerShadow: readonly Rule[] = [
  ["shadowOpacity", shadow, positive],
  ["shadowOffset", shadow, offset],
  ["shadowRadius", shadow, positive],
];
const ignored: Record<Component, readonly Rule[]> = {
  ScrollView: [
    ["scrollViewRef", "Use ref on ScrollView to measure or scroll it.", ref],
    ["innerViewRef", "Put a ref on a View around the content to measure it.", ref],
    ["stickyHeaderIndices", "Place fixed headers outside the ScrollView.", nonempty],
    ["contentOffset", "Call scrollTo after layout to set the initial position.", offset],
    ["pagingEnabled", "Use snapToInterval with the page size for focus scrolling.", enabled],
    [
      "maintainVisibleContentPosition",
      "Use FlatList to keep the visible item in place when inserting rows.",
      (value) => value != null && value !== false,
    ],
  ],
  Text: [
    ["adjustsFontSizeToFit", "Choose a fontSize that fits or allow text to wrap.", enabled],
    ["onTextLayout", "Use onLayout for the text box. Line metrics are unavailable.", callback],
  ],
  TextInput: [
    ["submitBehavior", submit, (value) => value === "submit" || value === "newline"],
    ["blurOnSubmit", submit, (value) => value === false],
    ["enterKeyHint", keyLabel, (value) => !!value && value !== "enter"],
    ["returnKeyType", keyLabel, (value) => !!value && value !== "default"],
    [
      "selection",
      "Use onSelectionChange to observe the keyboard position. Roku controls the caret.",
      (value) => typeof value === "object" && value !== null && "start" in value,
    ],
    ["selectTextOnFocus", "Provide a clear action to replace the entire draft.", enabled],
    [
      "onContentSizeChange",
      "Use onLayout for the field size. The keyboard does not report content size.",
      callback,
    ],
  ],
  Image: [
    ["children", "Place an absolute Image and its overlay together in a View.", hasContent],
    ["capInsets", "Provide artwork sized for the destination.", offset],
    ["blurRadius", "Provide a blurred source image.", positive],
    ["srcSet", "Choose a single image with source or src.", (value) => !!value],
  ],
  View: [],
  Pressable: [],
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
  if (!style) return;
  if (
    component === "Text" &&
    style.textDecorationLine != null &&
    "children" in props &&
    hasContent(props.children) &&
    visibleColor(style.textDecorationColor ?? style.color)
  )
    report(style, decoration, "style.");
  if (positive(style.outlineWidth) && visibleColor(style.outlineColor))
    report(style, outline, "style.");
  report(style, independentShadows, "style.");
  // The layer shadow defaults to zero opacity. Android also uses shadowColor
  // with elevation, independently of that opacity.
  const layer = positive(style.shadowOpacity);
  if (layer || positive(style.elevation)) report(style, shadowColor, "style.");
  if (layer && visibleColor(style.shadowColor)) report(style, layerShadow, "style.");
}
