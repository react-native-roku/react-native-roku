import { yogaAspectRatio } from "../layout/aspectRatio";
import Yoga, { type YogaNode } from "../layout/yoga";
import type { LayoutStyle } from "../layout/flexLayout";
import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";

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
const ALIGNMENTS = {
  auto: Yoga.ALIGN_AUTO,
  "flex-start": Yoga.ALIGN_FLEX_START,
  center: Yoga.ALIGN_CENTER,
  "flex-end": Yoga.ALIGN_FLEX_END,
  stretch: Yoga.ALIGN_STRETCH,
  baseline: Yoga.ALIGN_BASELINE,
  "space-between": Yoga.ALIGN_SPACE_BETWEEN,
  "space-around": Yoga.ALIGN_SPACE_AROUND,
};
const DIRECTIONS = {
  row: Yoga.FLEX_DIRECTION_ROW,
  column: Yoga.FLEX_DIRECTION_COLUMN,
  "row-reverse": Yoga.FLEX_DIRECTION_ROW_REVERSE,
  "column-reverse": Yoga.FLEX_DIRECTION_COLUMN_REVERSE,
};
const JUSTIFY = {
  "flex-start": Yoga.JUSTIFY_FLEX_START,
  center: Yoga.JUSTIFY_CENTER,
  "flex-end": Yoga.JUSTIFY_FLEX_END,
  "space-between": Yoga.JUSTIFY_SPACE_BETWEEN,
  "space-around": Yoga.JUSTIFY_SPACE_AROUND,
  "space-evenly": Yoga.JUSTIFY_SPACE_EVENLY,
};

function dimension(value: unknown, name: string): number | string {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && (value === "auto" || /^-?\d+(?:\.\d+)?%$/.test(value)))
    return value;
  throw new RokuHostError(
    "C03_LAYOUT_VALUE",
    `${name}=${String(value)} is not a supported dimension`,
  );
}
function numeric(value: unknown, name: string): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new RokuHostError("C03_LAYOUT_VALUE", `${name} must be finite`);
}
function enumValue<T extends Record<string, number>>(
  values: T,
  value: unknown,
  name: string,
): T[keyof T] {
  if (typeof value === "string" && value in values) return values[value] as T[keyof T];
  throw new RokuHostError("C03_LAYOUT_VALUE", `${name}=${String(value)} is not implemented`);
}

function gapValue(value: unknown, name: string): number {
  if (typeof value === "string" && /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)%$/.test(value)) {
    degraded(
      "C03_GAP",
      "Yoga 2 supports point gutters only. Percentage gaps are treated as 0.",
      "percentage-gap",
    );
    return 0;
  }
  const gap = numeric(value, name);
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

type Writer = (node: YogaNode, value: unknown) => void;
const writers: Record<string, Writer> = Object.create(null);
const enumWriter =
  (
    setter:
      | "setFlexDirection"
      | "setAlignItems"
      | "setAlignSelf"
      | "setAlignContent"
      | "setJustifyContent"
      | "setFlexWrap"
      | "setPositionType"
      | "setDisplay"
      | "setOverflow",
    values: Record<string, number>,
    fallback: number,
    name: string,
  ): Writer =>
  (node, value) =>
    node[setter](value == null ? fallback : enumValue(values, value, name));

writers.flexDirection = enumWriter(
  "setFlexDirection",
  DIRECTIONS,
  Yoga.FLEX_DIRECTION_COLUMN,
  "flexDirection",
);
writers.alignItems = enumWriter("setAlignItems", ALIGNMENTS, Yoga.ALIGN_STRETCH, "alignItems");
writers.alignSelf = enumWriter("setAlignSelf", ALIGNMENTS, Yoga.ALIGN_AUTO, "alignSelf");
writers.alignContent = enumWriter(
  "setAlignContent",
  ALIGNMENTS,
  Yoga.ALIGN_FLEX_START,
  "alignContent",
);
writers.justifyContent = enumWriter(
  "setJustifyContent",
  JUSTIFY,
  Yoga.JUSTIFY_FLEX_START,
  "justifyContent",
);
writers.flexWrap = enumWriter(
  "setFlexWrap",
  { nowrap: Yoga.WRAP_NO_WRAP, wrap: Yoga.WRAP_WRAP, "wrap-reverse": Yoga.WRAP_WRAP_REVERSE },
  Yoga.WRAP_NO_WRAP,
  "flexWrap",
);
writers.position = enumWriter(
  "setPositionType",
  { relative: Yoga.POSITION_TYPE_RELATIVE, absolute: Yoga.POSITION_TYPE_ABSOLUTE },
  Yoga.POSITION_TYPE_RELATIVE,
  "position",
);
writers.display = enumWriter(
  "setDisplay",
  { flex: Yoga.DISPLAY_FLEX, none: Yoga.DISPLAY_NONE },
  Yoga.DISPLAY_FLEX,
  "display",
);
writers.overflow = enumWriter(
  "setOverflow",
  { visible: Yoga.OVERFLOW_VISIBLE, hidden: Yoga.OVERFLOW_HIDDEN, scroll: Yoga.OVERFLOW_SCROLL },
  Yoga.OVERFLOW_VISIBLE,
  "overflow",
);

for (const [name, setter] of [
  ["flex", "setFlex"],
  ["flexGrow", "setFlexGrow"],
  ["flexShrink", "setFlexShrink"],
] as const) {
  writers[name] = (node, value) => node[setter](value == null ? NaN : numeric(value, name));
}
writers.aspectRatio = (node, value) => node.setAspectRatio(yogaAspectRatio(value));
for (const [name, setter, percentSetter] of DIMENSIONS) {
  writers[name] = (node, authored) => {
    const value = authored == null ? undefined : dimension(authored, name);
    if (value === "auto" || value === undefined) {
      if (name === "width") node.setWidthAuto();
      else if (name === "height") node.setHeightAuto();
      else if (name === "flexBasis") node.setFlexBasisAuto();
      else if (value === undefined) node[setter](NaN);
      else throw new RokuHostError("C03_LAYOUT_VALUE", name + " does not admit auto");
    } else if (typeof value === "string") node[percentSetter](Number.parseFloat(value));
    else node[setter](value);
  };
}
for (const [suffix, edge] of Object.entries(EDGES)) {
  const margin = "margin" + suffix,
    padding = "padding" + suffix,
    border = "border" + suffix + "Width";
  writers[margin] = (node, authored) => {
    const value = authored == null ? NaN : dimension(authored, margin);
    if (value === "auto") node.setMarginAuto(edge);
    else if (typeof value === "string") node.setMarginPercent(edge, Number.parseFloat(value));
    else node.setMargin(edge, value);
  };
  writers[padding] = (node, authored) => {
    const value = authored == null ? NaN : dimension(authored, padding);
    if (value === "auto")
      throw new RokuHostError("C03_LAYOUT_VALUE", padding + " does not admit auto");
    if (typeof value === "string") node.setPaddingPercent(edge, Number.parseFloat(value));
    else node.setPadding(edge, value);
  };
  writers[border] = (node, value) =>
    node.setBorder(edge, value == null ? NaN : numeric(value, border));
}

// Aliases can affect multiple edges. Diff their resolved values so deleting a
// longhand reveals the shorthand, independently of property insertion order.
const compound = [
  ["left", "insetInline", "inset"],
  ["top", "insetBlockStart", "insetBlock", "inset"],
  ["right", "insetInline", "inset"],
  ["bottom", "insetBlockEnd", "insetBlock", "inset"],
  ["insetInlineStart", "start"],
  ["insetInlineEnd", "end"],
  ["columnGap", "gap"],
  ["rowGap", "gap"],
];
const aliasBits: Record<string, number> = Object.create(null);
for (const [i, keys] of compound.entries()) {
  for (const key of keys) aliasBits[key] = (aliasBits[key] ?? 0) | (1 << i);
}
function resolved(style: LayoutStyle, keys: string[]) {
  for (const key of keys) if (style[key] != null) return style[key];
}

export function applyChangedStyle(
  node: YogaNode,
  applied: Record<string, unknown>,
  next: LayoutStyle,
): number {
  let mask = 0,
    changed = 0;
  for (const key in next) {
    const write = writers[key];
    const value = next[key];
    if (write) {
      if (value === applied[key]) continue;
      write(node, value);
      applied[key] = value;
      changed |= key === "display" ? 2 : 1;
    } else mask |= aliasBits[key] ?? 0;
  }
  for (const key in applied) {
    const write = writers[key];
    if (write) {
      if (key in next) continue;
      write(node, undefined);
      delete applied[key];
      changed |= key === "display" ? 2 : 1;
    } else mask |= aliasBits[key] ?? 0;
  }
  for (let i = 0; mask; i++, mask >>>= 1) {
    if (!(mask & 1)) continue;
    const keys = compound[i],
      key = keys[0],
      value = resolved(next, keys);
    if (value === applied[key]) continue;
    if (i >= 6)
      node.setGap(
        i === 6 ? Yoga.GUTTER_COLUMN : Yoga.GUTTER_ROW,
        value == null ? 0 : gapValue(value, key),
      );
    else {
      const length = value == null ? NaN : dimension(value, key);
      if (length === "auto")
        throw new RokuHostError("C03_LAYOUT_VALUE", key + " does not admit auto");
      if (typeof length === "string") node.setPositionPercent(i, Number.parseFloat(length));
      else node.setPosition(i, length);
    }
    if (value === undefined) delete applied[key];
    else applied[key] = value;
    changed |= 1;
  }
  return changed;
}
