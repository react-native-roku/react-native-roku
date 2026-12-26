declare const __RNR_PERF_TRACE__: boolean;
import { yogaAspectRatio } from "./aspectRatio";
import Yoga, { createLayoutConfig, setMeasureFunc, type YogaNode } from "./yoga";
import { degraded } from "../host/degrade";
import { LOGICAL_SPACING_KEYS, LOGICAL_SPACING_SUFFIXES, resolveYogaStyle } from "./logicalSpacing";
import { RokuHostError } from "../scene/sceneGraph.types";
import {
  captureStyle,
  captureValue,
  hasOnlyBuiltinObjectPrototypeFields,
  sameCapturedValue,
  sameStyle,
  type LayoutStyleSnapshot,
} from "./layoutReuse";

export type LayoutStyle = Readonly<Record<string, unknown>>;
export interface LayoutInput {
  readonly style: LayoutStyle;
  readonly children: readonly LayoutInput[];
  readonly text?: string;
  /** Stable identity in a persistent {@link FlexLayoutTree}. Defaults to the input object. */
  readonly key?: object;
  /** Extra values that text measurement depends on, such as line limits or inline runs. */
  readonly measureKey?: unknown;
  /**
   * The children are exactly as in the last layout, and are not supplied: the
   * tree keeps their nodes and cached results. While the node is display:none
   * its children are detached from Yoga, so that Yoga does not zero them and
   * lose their results; they are attached again when it is shown. A node that
   * has no children to keep in the tree is reported in
   * {@link FlexLayoutTree.missingRetained} and laid out as a leaf.
   */
  readonly retained?: boolean;
}
export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export type TextMeasure = (
  node: LayoutInput,
  width: number | undefined,
  height: number | undefined,
) => { width: number; height: number };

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

function applyStyle(node: YogaNode, authoredStyle: LayoutStyle): void {
  const style = resolveYogaStyle(authoredStyle);
  for (const [name, setter, percentSetter] of DIMENSIONS) {
    const authored = style[name];
    if (authored == null) continue;
    const value = dimension(authored, name);
    if (value === undefined) continue;
    if (value === "auto") {
      if (name === "width") node.setWidthAuto();
      else if (name === "height") node.setHeightAuto();
      // Styles are applied to a freshly reset node. Its default flex basis is
      // already auto; the old JS setter accepts numbers/percentages but rejects this token.
    } else if (typeof value === "string") node[percentSetter](Number.parseFloat(value));
    else node[setter](value);
  }
  node.setFlexDirection(
    enumValue(
      DIRECTIONS,
      style.flexDirection ?? "column",
      "flexDirection",
      Yoga.FLEX_DIRECTION_COLUMN,
    ),
  );
  if (style.flex != null) node.setFlex(numeric(style.flex, "flex"));
  if (style.flexGrow != null) node.setFlexGrow(numeric(style.flexGrow, "flexGrow"));
  if (style.flexShrink != null) node.setFlexShrink(numeric(style.flexShrink, "flexShrink"));
  if (style.aspectRatio != null) node.setAspectRatio(layoutAspectRatio(style.aspectRatio));
  if (style.alignItems != null)
    node.setAlignItems(enumValue(ALIGNMENTS, style.alignItems, "alignItems", Yoga.ALIGN_STRETCH));
  if (style.alignSelf != null)
    node.setAlignSelf(enumValue(ALIGNMENTS, style.alignSelf, "alignSelf", Yoga.ALIGN_AUTO));
  if (style.alignContent != null)
    node.setAlignContent(
      enumValue(ALIGNMENTS, style.alignContent, "alignContent", Yoga.ALIGN_FLEX_START),
    );
  if (style.justifyContent != null)
    node.setJustifyContent(
      enumValue(JUSTIFY, style.justifyContent, "justifyContent", Yoga.JUSTIFY_FLEX_START),
    );
  node.setFlexWrap(
    enumValue(
      {
        nowrap: Yoga.WRAP_NO_WRAP,
        wrap: Yoga.WRAP_WRAP,
        "wrap-reverse": Yoga.WRAP_WRAP_REVERSE,
      },
      style.flexWrap ?? "nowrap",
      "flexWrap",
      Yoga.WRAP_NO_WRAP,
    ),
  );
  node.setPositionType(
    enumValue(
      {
        relative: Yoga.POSITION_TYPE_RELATIVE,
        absolute: Yoga.POSITION_TYPE_ABSOLUTE,
      },
      style.position ?? "relative",
      "position",
      Yoga.POSITION_TYPE_RELATIVE,
    ),
  );
  if (style.display != null)
    node.setDisplay(
      enumValue(
        { flex: Yoga.DISPLAY_FLEX, none: Yoga.DISPLAY_NONE },
        style.display,
        "display",
        Yoga.DISPLAY_FLEX,
      ),
    );
  if (style.overflow != null)
    node.setOverflow(
      enumValue(
        {
          visible: Yoga.OVERFLOW_VISIBLE,
          hidden: Yoga.OVERFLOW_HIDDEN,
          scroll: Yoga.OVERFLOW_SCROLL,
        },
        style.overflow,
        "overflow",
        Yoga.OVERFLOW_VISIBLE,
      ),
    );
  for (const [suffix, edge] of Object.entries(EDGES)) {
    const margin = style[`margin${suffix}`];
    if (margin != null) {
      const value = dimension(margin, `margin${suffix}`, true);
      if (value === "auto") node.setMarginAuto(edge);
      else if (typeof value === "string") node.setMarginPercent(edge, Number.parseFloat(value));
      else if (value !== undefined) node.setMargin(edge, value);
    }
    const padding = style[`padding${suffix}`];
    if (padding != null) {
      const value = dimension(padding, `padding${suffix}`);
      if (typeof value === "string") node.setPaddingPercent(edge, Number.parseFloat(value));
      else if (value !== undefined) node.setPadding(edge, value);
    }
    const border = style[`border${suffix}Width`];
    if (border != null) node.setBorder(edge, numeric(border, `border${suffix}Width`));
  }
  for (let edge = 0; edge < POSITION_EDGES.length; edge++) {
    const length = positionLength(style, POSITION_EDGES[edge]);
    if (typeof length === "string") node.setPositionPercent(edge, Number.parseFloat(length));
    else if (length !== undefined) node.setPosition(edge, length);
  }
  // Yoga's gutters: a column gap separates items along a row, a row gap
  // separates lines, as in React Native.
  if (style.columnGap != null || style.gap != null)
    node.setGap(Yoga.GUTTER_COLUMN, gapValue(style.columnGap, "columnGap", style.gap));
  if (style.rowGap != null || style.gap != null)
    node.setGap(Yoga.GUTTER_ROW, gapValue(style.rowGap, "rowGap", style.gap));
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
const notYogaKeys = {
  has: (key: string) => !YOGA_STYLE_KEYS.has(key),
} as ReadonlySet<string>;

/** Counters for tests and host benchmarks. They describe work done, not timing. */
export const flexLayoutStatistics = {
  /** Yoga calculations that had pending changes. */
  solves: 0,
  /** Text measurements requested by Yoga. */
  measures: 0,
  /** Yoga nodes whose style was written. */
  styleWrites: 0,
  /** Yoga nodes created. */
  nodes: 0,
};

/** How much of the tree calculations covered, for tests and host benchmarks. */
export const flexLayoutScope = {
  /** Calculations that started below the root, at a layout boundary. */
  boundarySolves: 0,
  /** Records that calculations classified, solved and read back. A change
   * confined to a fixed-size box counts only that box's subtree. */
  scopeRecords: 0,
};

interface LayoutRecord {
  readonly key: object;
  readonly node: YogaNode;
  input: LayoutInput;
  /** Pass in which the record was last reached. */
  seen: number;
  /** Yoga style inputs of the last style write; undefined forces a write. */
  yogaStyle?: LayoutStyleSnapshot;
  /** Pass in which the style was last written. */
  written: number;
  /** The record was inside a display:none subtree at the last calculation. */
  hidden: boolean;
  /** Old Yoga's cached layout of this node may not be a function of its
   * constraints alone: see {@link FlexLayoutTree.calculate}. */
  uncached: boolean;
  /** A percentage in the node's own style, which resolves against its owner. */
  percentage: boolean;
  /** Position in the last layout order and the end of this node's subtree. */
  index: number;
  end: number;
  viewport?: { readonly width: number; readonly height: number };
  /** Yoga children of `node`. */
  direct: LayoutRecord[];
  parent?: LayoutRecord;
  /** The children are detached from Yoga while the node is hidden, so Yoga keeps their results. */
  frozen: boolean;
  /** The node whose children these are while it is frozen, and they are not in Yoga's tree. */
  owner?: LayoutRecord;
  /** Yoga zeroed this node as part of a display:none subtree, and its results are not to be trusted. */
  zeroed: boolean;
  /** The node is inside a frozen subtree: Yoga never reaches it. */
  shelved: boolean;
  /** Every descendant, and those attached to Yoga below nodes that are not frozen. */
  family?: { readonly all: readonly LayoutRecord[]; readonly attached: readonly LayoutRecord[] };
  /** Pass in which a retained node's calculation listed this record in the layout order. */
  listed: number;
  measuring: boolean;
  /** Yoga called the measure function since the node was last marked dirty. */
  measured: boolean;
  measureInputs?: {
    readonly text: string;
    readonly style?: LayoutStyleSnapshot;
    readonly extra: unknown;
  };
  rect?: LayoutRect;
}

const MARGIN_SUFFIXES = [...Object.keys(EDGES), ...LOGICAL_SPACING_SUFFIXES];
const zeroRect: LayoutRect = Object.freeze({ x: 0, y: 0, width: 0, height: 0 });

/**
 * One Yoga node per layout key, kept across calculations. Only changed styles,
 * child lists and text measurements reach Yoga, so calculateLayout can reuse its
 * own cached results for everything else. Executes asm.js Yoga without assuming
 * Wasm support; its supported subset is explicitly tested.
 */
export class FlexLayoutTree {
  private readonly config = createLayoutConfig();
  private readonly scratch: YogaNode;
  private records = new Map<object, LayoutRecord>();
  private order: LayoutRecord[] = [];
  private root?: LayoutRecord;
  private pass = 0;
  private changed = false;
  private measure?: TextMeasure;
  private disposed = false;
  /** Records whose rectangle changed in the last calculation. */
  private moved = new Set<LayoutRecord>();
  /**
   * Every record whose rectangle changed in the latest {@link update}, and in
   * those it followed while none of them was applied; undefined after a
   * complete {@link layout}, which reports no change set.
   */
  private latestMoved?: Set<LayoutRecord>;
  /**
   * Records Yoga must lay out again, since the last calculation. The value is
   * true when the change can alter the record's own size or position (a style
   * write, a new node) and false when only its contents changed (children,
   * text). See {@link FlexLayoutTree.boundaries}.
   */
  private dirt = new Map<LayoutRecord, boolean>();
  /** Running count of records with percentages in layout order; see percentBelow. */
  private percentPrefix?: number[];
  /** Something changed that cannot be attributed to records: lay out from the root. */
  private full = true;
  /** Retained inputs of the last {@link layout} that had no children to keep. */
  missingRetained: LayoutInput[] = [];

  constructor() {
    this.scratch = this.createNode();
  }

  /** Whether Yoga measured this key's text for its current geometry. */
  measured(key: object): boolean {
    return this.records.get(key)?.measured ?? false;
  }

  /**
   * Apply new styles and text to existing nodes, keeping the tree's structure,
   * and recalculate. Returns the rectangles that changed, or undefined when a
   * change needs a complete {@link layout} pass: an unknown node, a different
   * viewport, a change between text and children, gap emulation around the
   * node, or inherited Object.prototype fields.
   */
  update(
    changes: readonly LayoutInput[],
    viewport: { width: number; height: number },
    measureText?: TextMeasure,
    /**
     * The layout this one follows was never applied (a newer commit replaced it
     * in flight): the rectangles that changed in it are reported too, as the
     * caller's own are older than Yoga's.
     */
    unapplied = false,
  ): Map<object, LayoutRect> | undefined {
    const root = this.root;
    if (
      this.disposed ||
      !root ||
      // What the unapplied layout changed is not known.
      (unapplied && !this.latestMoved) ||
      root.viewport?.width !== viewport.width ||
      root.viewport?.height !== viewport.height ||
      !hasOnlyBuiltinObjectPrototypeFields()
    )
      return undefined;
    try {
      this.pass++;
      this.measure = measureText;
      for (const input of changes) {
        const record = this.records.get(input.key ?? input);
        const { style } = input;
        if (
          !record ||
          (record !== root && !record.parent) ||
          (input.text != null) !== record.measuring
        )
          return undefined;
        record.input = { ...input, children: record.input.children };
        if (!record.yogaStyle || !sameStyle(style, record.yogaStyle, notYogaKeys))
          this.writeStyle(record, style, record.viewport);
        // Shown again: its children go back to Yoga.
        if (record.frozen && style.display !== "none") {
          if (record.family) return undefined;
          this.thaw(record);
        }
        if (input.text != null) this.updateMeasurement(record, record.input, false, false);
      }
      if (this.changed) this.calculate(viewport);
      else this.moved.clear();
      const reported = new Set(unapplied ? this.latestMoved : undefined);
      for (const record of this.moved) reported.add(record);
      this.latestMoved = reported;
      return new Map([...reported].map((record) => [record.key, record.rect!]));
    } catch (error) {
      this.clear();
      throw error;
    } finally {
      this.measure = undefined;
    }
  }

  layout(
    input: LayoutInput,
    viewport: { width: number; height: number },
    measureText?: TextMeasure,
    options: { remeasure?: boolean } = {},
  ): Map<LayoutInput, LayoutRect> {
    if (
      !(viewport.width > 0) ||
      !(viewport.height > 0) ||
      !Number.isFinite(viewport.width) ||
      !Number.isFinite(viewport.height)
    ) {
      throw new RokuHostError("C03_VIEWPORT", "Layout requires a finite, positive viewport");
    }
    if (this.disposed)
      throw new RokuHostError("C03_LAYOUT_TREE", "A disposed layout tree cannot be reused");
    try {
      this.pass++;
      this.latestMoved = undefined;
      this.order = [];
      this.missingRetained = [];
      this.measure = measureText;
      // Inherited Object.prototype fields can change any style lookup without
      // changing an own property. Rewrite every style; Yoga ignores equal ones.
      const polluted = !hasOnlyBuiltinObjectPrototypeFields();
      const root = this.visit(input, { ...viewport }, polluted, !!options.remeasure);
      if (root.parent) {
        this.detach(root);
        this.full = true;
      }
      if (root !== this.root) {
        this.root = root;
        this.changed = true;
        this.full = true;
      }
      this.sweep();
      this.indexOrder();
      if (this.changed) this.calculate(viewport);
      const result = new Map<LayoutInput, LayoutRect>();
      for (const record of this.order)
        if (record.listed !== this.pass) result.set(record.input, record.rect!);
      return result;
    } catch (error) {
      // A rejected style or measurement can leave Yoga half updated.
      this.clear();
      throw error;
    } finally {
      this.measure = undefined;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    Yoga.Node.destroy(this.scratch);
    Yoga.Config.destroy(this.config);
  }

  private createNode(): YogaNode {
    const config = this.config;
    flexLayoutStatistics.nodes++;
    return Yoga.Node.createWithConfig(config);
  }

  private visit(
    input: LayoutInput,
    viewport: { width: number; height: number } | undefined,
    polluted: boolean,
    remeasure: boolean,
  ): LayoutRecord {
    const key = input.key ?? input;
    let record = this.records.get(key);
    if (!record) {
      record = {
        key,
        node: this.createNode(),
        input,
        seen: 0,
        written: 0,
        uncached: false,
        percentage: false,
        index: 0,
        end: 0,
        hidden: false,
        direct: [],
        frozen: false,
        zeroed: false,
        shelved: false,
        listed: 0,
        measuring: false,
        measured: false,
      };
      this.records.set(key, record);
      this.mark(record, true);
    }
    if (record.seen === this.pass)
      throw new RokuHostError("C03_LAYOUT_TREE", "A layout node cannot appear twice in one tree");
    record.seen = this.pass;
    record.input = input;
    this.order.push(record);
    const { style } = input;

    if (
      polluted ||
      !record.yogaStyle ||
      !sameStyle(style, record.yogaStyle, notYogaKeys) ||
      record.viewport?.width !== viewport?.width ||
      record.viewport?.height !== viewport?.height
    )
      this.writeStyle(record, style, viewport);

    if (input.retained && input.text == null) {
      if (record.direct.length && !record.measuring) {
        this.keep(record, style.display === "none");
        return record;
      }
      this.missingRetained.push(input);
    }
    if (input.text != null) {
      if (input.children.length)
        throw new RokuHostError(
          "C03_TEXT_CHILDREN",
          "Measured text cannot also own layout children",
        );
      if (!this.measure)
        throw new RokuHostError("C04_TEXT_METRICS", "A real text-metric adapter must be supplied");
      this.setChildren(record, []);
      this.updateMeasurement(record, input, polluted, remeasure);
      return record;
    }
    if (record.measuring) {
      record.node.unsetMeasureFunc();
      record.measuring = false;
      record.measured = false;
      record.measureInputs = undefined;
      this.mark(record, true);
    }
    record.family = undefined;
    // A hidden node's children stay out of Yoga, which would zero them and lose their
    // results; they are laid out when the node is shown. The root is never hidden.
    if (viewport === undefined && style.display === "none") {
      this.hold(
        record,
        input.children.map((child) => this.visit(child, undefined, polluted, remeasure)),
      );
      return record;
    }
    if (record.frozen) this.thaw(record);
    this.setChildren(
      record,
      input.children.map((child) => this.visit(child, undefined, polluted, remeasure)),
    );
    return record;
  }

  /**
   * Keep a retained node's descendants as they are. Hidden, the node's children
   * leave Yoga, which would otherwise zero them and drop their results; shown,
   * they come back and the descendants join the layout order.
   */
  private keep(record: LayoutRecord, hidden: boolean): void {
    const family = (record.family ??= describeFamily(record));
    if (hidden && !record.frozen) this.freeze(record);
    else if (!hidden && record.frozen) this.thaw(record);
    for (const descendant of family.all) descendant.seen = this.pass;
    if (hidden) return;
    for (const descendant of family.attached) {
      descendant.listed = this.pass;
      this.order.push(descendant);
    }
  }

  private freeze(record: LayoutRecord): void {
    this.hold(record, record.direct);
  }

  /** Take over `direct` as the children of a hidden node, without giving them to Yoga. */
  private hold(record: LayoutRecord, direct: LayoutRecord[]): void {
    for (const child of record.direct)
      if (child.parent === record) {
        record.node.removeChild(child.node);
        child.parent = undefined;
      }
    for (const child of direct) {
      if (child.parent) this.detach(child);
      child.owner = record;
    }
    record.direct = direct;
    record.frozen = true;
    this.mark(record, false);
  }

  private thaw(record: LayoutRecord): void {
    record.direct.forEach((child, index) => {
      record.node.insertChild(child.node, index);
      child.parent = record;
      child.owner = undefined;
    });
    record.frozen = false;
    this.mark(record, false);
  }

  /** Build a record's complete Yoga style on the reset scratch node. */
  private buildStyle(
    style: LayoutStyle,
    viewport: { width: number; height: number } | undefined,
  ): void {
    const scratch = this.scratch;
    scratch.reset();
    applyStyle(scratch, style);
    if (viewport) {
      scratch.setWidth(viewport.width);
      scratch.setHeight(viewport.height);
    }
  }

  private writeStyle(
    record: LayoutRecord,
    style: LayoutStyle,
    viewport: { width: number; height: number } | undefined,
  ): void {
    // Copying a complete style marks the target dirty only when it differs
    // from the target's current style.
    this.buildStyle(style, viewport);
    record.node.copyStyle(this.scratch);
    record.yogaStyle = captureStyle(style, notYogaKeys);
    record.viewport = viewport;
    record.written = this.pass;
    const basis = style.flexBasis;
    const percentage = Object.getOwnPropertyNames(style).some((key) => {
      const value = style[key];
      return YOGA_STYLE_KEYS.has(key) && typeof value === "string" && value.endsWith("%");
    });
    if (percentage !== record.percentage) this.percentPrefix = undefined;
    record.percentage = percentage;
    record.uncached =
      (basis != null && basis !== "auto") ||
      (typeof style.flex === "number" && style.flex > 0) ||
      record.percentage;
    flexLayoutStatistics.styleWrites++;
    this.mark(record, true);
  }

  private updateMeasurement(
    record: LayoutRecord,
    input: LayoutInput,
    polluted: boolean,
    remeasure: boolean,
  ): void {
    if (!record.measuring) {
      setMeasureFunc(record.node, (width, widthMode, height, heightMode) => {
        const measure = this.measure;
        if (!measure)
          throw new RokuHostError(
            "C04_TEXT_METRICS",
            "A real text-metric adapter must be supplied",
          );
        record.measured = true;
        flexLayoutStatistics.measures++;
        const result = measure(
          record.input,
          widthMode === Yoga.MEASURE_MODE_UNDEFINED ? undefined : width,
          heightMode === Yoga.MEASURE_MODE_UNDEFINED ? undefined : height,
        );
        if (
          !Number.isFinite(result.width) ||
          !Number.isFinite(result.height) ||
          result.width < 0 ||
          result.height < 0
        )
          throw new RokuHostError(
            "C04_TEXT_METRICS",
            "Text measurement returned invalid dimensions",
          );
        return heightMode === Yoga.MEASURE_MODE_AT_MOST && height === 0
          ? { width: result.width, height: 0 }
          : result;
      });
      record.measuring = true;
      record.measured = false;
      record.node.markDirty();
      this.mark(record, true);
    }
    const previous = record.measureInputs;
    const same =
      !polluted &&
      !remeasure &&
      !!previous &&
      previous.text === input.text &&
      !!previous.style &&
      sameStyle(input.style, previous.style, PAINT_STYLE_KEYS) &&
      sameCapturedValue(input.measureKey, previous.extra);
    if (!same) {
      record.measureInputs = {
        text: input.text!,
        style: captureStyle(input.style, PAINT_STYLE_KEYS),
        extra: captureValue(input.measureKey),
      };
      // Yoga's cached results for this node never used its text unless the
      // measure function ran. Only then can new text change its geometry.
      if (record.measured) {
        record.node.markDirty();
        record.measured = false;
        this.mark(record, false);
      }
    }
  }

  private setChildren(record: LayoutRecord, direct: LayoutRecord[]): void {
    if (sameRecords(record.direct, direct)) return;
    this.mark(record, false);
    this.reconcile(record, record.direct, direct);
    record.direct = direct;
  }

  /** Move Yoga children to `next` while keeping unchanged ones attached, so
   * their cached layouts survive. */
  private reconcile(
    record: LayoutRecord,
    current: readonly LayoutRecord[],
    next: readonly LayoutRecord[],
  ): void {
    const owner = record.node;
    const wanted = new Set(next);
    const live = current.filter((child) => {
      if (wanted.has(child) && child.parent === record) return true;
      if (child.parent === record) {
        owner.removeChild(child.node);
        child.parent = undefined;
      }
      return false;
    });
    for (let index = 0; index < next.length; index++) {
      const child = next[index];
      if (live[index] === child) continue;
      const existing = live.indexOf(child);
      if (existing >= 0) {
        owner.removeChild(child.node);
        live.splice(existing, 1);
      } else if (child.parent) this.detach(child);
      owner.insertChild(child.node, index);
      live.splice(index, 0, child);
      child.parent = record;
    }
  }

  private detach(child: LayoutRecord): void {
    const parent = child.parent!;
    parent.node.removeChild(child.node);
    this.mark(parent, false);
    parent.direct = parent.direct.filter((entry) => entry !== child);
    child.parent = undefined;
  }

  private sweep(): void {
    for (const [key, record] of this.records) {
      if (record.seen === this.pass) continue;
      this.records.delete(key);
      if (record.parent?.seen === this.pass) this.detach(record);
      this.release(record);
    }
  }

  private release(record: LayoutRecord): void {
    this.dirt.delete(record);
    const parent = record.node.getParent();
    if (parent) parent.removeChild(record.node);
    Yoga.Node.destroy(record.node);
  }

  private clear(): void {
    const records = [...this.records.values()];
    this.records = new Map();
    this.order = [];
    this.root = undefined;
    this.latestMoved = undefined;
    this.changed = true;
    this.full = true;
    // Detach every child first so no freed node remains attached to an owner.
    for (const record of records) {
      for (const child of record.direct)
        if (child.parent === record) record.node.removeChild(child.node);
      record.direct = [];
    }
    for (const record of records) {
      record.parent = undefined;
      this.release(record);
    }
  }

  /** Remember that Yoga has to lay this record out again. */
  private mark(record: LayoutRecord, own: boolean): void {
    this.changed = true;
    this.dirt.set(record, own || this.dirt.get(record) === true);
  }

  /** Record each node's place in the layout order and where its subtree ends. */
  private indexOrder(): void {
    const { order } = this;
    this.percentPrefix = undefined;
    for (let index = 0; index < order.length; index++)
      order[index].end = (order[index].index = index) + 1;
    for (let index = order.length - 1; index > 0; index--) {
      const record = order[index];
      const above = record.parent ?? record.owner;
      if (above) above.end = Math.max(above.end, record.end);
    }
  }

  /**
   * Whether this node's box is fixed: nothing inside it can change its size, so
   * nothing outside it can notice a change inside. It is visible and has a
   * numeric width and height. Every other part of the style is checked
   * because old Yoga reads it from outside the node:
   *
   * - Percentages, auto margins and aspect ratio can tie the size to the
   *   owner or the contents.
   * - An absolute node does not move its siblings, and baseline alignment
   *   skips it. An in-flow node must not grow, and with `strict` must not
   *   shrink either. Without `strict`, a shrinkable node counts only while
   *   its last solved size equals its style, which holds as long as nothing
   *   outside the boundaries changed (see {@link FlexLayoutTree.boundaries}).
   * - A baseline-aligned node, or one under a baseline-aligned ancestor,
   *   takes its parent's alignment from its first child.
   *
   * Old Yoga resolves percentages of the children against the owner size it
   * was given, which a calculation started at the node does not know. An
   * absolute node is laid out with its own size as the owner size, so a
   * calculation from it passes the same, but only without margins. For any
   * other node percentages anywhere below it keep it from being fixed.
   */
  private isFixedBox(record: LayoutRecord, strict: boolean): boolean {
    const style = record.input.style;
    const { parent, rect } = record;
    if (
      !parent ||
      !rect ||
      record.hidden ||
      record.percentage ||
      record.uncached ||
      style.display === "none" ||
      (style.aspectRatio != null && style.aspectRatio !== "auto") ||
      !(rect.width === style.width && rect.height === style.height) ||
      !Number.isFinite(style.width) ||
      !Number.isFinite(style.height)
    )
      return false;
    if (style.position === "absolute")
      return !MARGIN_SUFFIXES.some((suffix) => style[`margin${suffix}`] != null);
    if (
      Number(style.flexGrow) > 0 ||
      (style.flex != null && style.flex !== 0) ||
      (strict && style.flexShrink != null && style.flexShrink !== 0) ||
      MARGIN_SUFFIXES.some((suffix) => style[`margin${suffix}`] === "auto")
    )
      return false;
    for (let at: LayoutRecord | undefined = record; at; at = at.parent)
      if (at.input.style.alignSelf === "baseline" || (at !== record && isBaselineLine(at)))
        return false;
    return !this.percentBelow(record);
  }

  /** Whether a style below this node has a percentage. */
  private percentBelow(record: LayoutRecord): boolean {
    let prefix = this.percentPrefix;
    if (!prefix) {
      prefix = this.percentPrefix = [0];
      for (const entry of this.order)
        prefix.push(prefix[prefix.length - 1] + (entry.percentage ? 1 : 0));
    }
    return prefix[record.end] - prefix[record.index + 1] > 0;
  }

  /**
   * The outermost boundaries that contain every change since the last
   * calculation, or undefined when some change can reach beyond a boundary and
   * the calculation must start at the root. A change to a node's own style may
   * alter its size or position, so it needs a boundary above it; a change to its
   * children or text only needs the node itself to be a boundary.
   */
  private boundaries(): LayoutRecord[] | undefined {
    if (this.full || !this.dirt.size) return undefined;
    const chosen = new Set<LayoutRecord>();
    for (const [record, own] of this.dirt) {
      let found: LayoutRecord | undefined;
      for (let at = own ? record.parent : record; at; at = at.parent) {
        if (this.dirt.get(at) !== true && this.isFixedBox(at, false)) {
          found = at;
          break;
        }
      }
      if (!found) return undefined;
      chosen.add(found);
    }
    const sorted = [...chosen].sort((a, b) => a.index - b.index);
    const outer: LayoutRecord[] = [];
    let covered = 0;
    for (const record of sorted) {
      if (record.index < covered) continue;
      outer.push(record);
      covered = record.end;
    }
    return outer;
  }

  private calculate(viewport: { width: number; height: number }): void {
    const boundaries = this.boundaries();
    this.moved.clear();
    flexLayoutStatistics.solves++;
    if (boundaries) flexLayoutScope.boundarySolves += boundaries.length;
    // Yoga zeroes a display:none subtree but never lays it out. Its nodes can
    // stay dirty, which stops later dirty marks from reaching the root, so use
    // the zero geometry a fresh tree reports instead of Yoga's values.
    const hidden = new Set<LayoutRecord>();
    // A fixed box that nothing inside changed keeps its contents' layout: they
    // depend only on its size. Such boxes are read back themselves, since their
    // position can change, but not their descendants. Every node that changed,
    // and every ancestor of one, is walked.
    const changedPath = new Set<LayoutRecord>();
    const freeze = !this.full && this.dirt.size > 0;
    if (freeze)
      for (const record of this.dirt.keys())
        for (let at: LayoutRecord | undefined = record; at && !changedPath.has(at); at = at.parent)
          changedPath.add(at);
    // A calculation from a boundary lays out only that node's subtree. Yoga
    // keeps the nodes above it dirty, so a later calculation from the root
    // lays them out again and sets the boundary's position then.
    const scopes = (boundaries ?? [this.root!]).map((top) => {
      const scope: LayoutRecord[] = [];
      for (let index = top.index; index < top.end;) {
        const record = this.order[index];
        const wasHidden = record.hidden;
        this.classify(record, hidden);
        scope.push(record);
        index =
          freeze &&
          !changedPath.has(record) &&
          !wasHidden &&
          !hidden.has(record) &&
          this.isFixedBox(record, true)
            ? record.end
            : index + 1;
      }
      flexLayoutScope.scopeRecords += scope.length;
      return scope;
    });
    // Old Yoga reads a baseline from the layout state its descendants were last
    // left in, which depends on which of its earlier passes ran. Laying the nodes
    // a baseline comes from out again leaves the state a fresh tree has.
    for (const scope of scopes)
      for (const record of scope)
        if (!hidden.has(record) && this.alignedByBaseline(record))
          for (let at: LayoutRecord | undefined = record; at; at = this.baselineChild(at))
            if (at.parent) this.invalidate(at);
    // Old Yoga's cached layouts are not always a function of a node's
    // constraints: a definite flex basis (flex > 0 or an explicit basis) is kept
    // from whichever earlier calculation computed it, and percentages resolve
    // against owner sizes the cache does not compare. Marking such nodes dirty
    // resets both, so every calculation matches a fresh tree; all other cached
    // results depend only on constraints and are reused.
    for (const scope of scopes)
      for (const record of scope)
        if (record.uncached && record.parent && !hidden.has(record)) this.invalidate(record);
    // Old Yoga can hand a text node with a margin a size measured under other
    // constraints: to decide whether new constraints are stricter, its cache
    // compares the previous available size, margin included, with the new one
    // less the margin, so a title that gains less room than its margin keeps
    // the narrower wrap. Without a margin both sides agree, and the cache only
    // reuses a measurement whose constraints match or are stricter and still
    // fit, which greedy wrapping reproduces. Marking every text dirty also
    // dirtied every ancestor and laid a text-heavy screen out again in full on
    // each commit (2.9 s for a large app's settings on a Roku Ultra), so only text
    // with a margin is marked.
    for (const scope of scopes)
      for (const record of scope)
        if (record.measuring && record.measured && !hidden.has(record) && hasMargin(record))
          this.invalidate(record);
    const solve = () => {
      let started!: number;
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        started = Date.now();
      if (boundaries)
        for (const boundary of boundaries)
          // Old Yoga gives an absolute node its own size as the owner size.
          boundary.node.calculateLayout(
            ownerSize(boundary.input.style.width),
            ownerSize(boundary.input.style.height),
            Yoga.DIRECTION_LTR,
          );
      else this.root!.node.calculateLayout(viewport.width, viewport.height, Yoga.DIRECTION_LTR);
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        console.log("RNR_COST yoga " + started + " " + Date.now());
    };
    // Yoga 2 gives a line that aligns items by baseline the cross size of a
    // measuring pass that leaves the items' descent out, so a fresh tree can
    // be shorter than its own items, and what the line keeps from earlier
    // calculations changes the result. Every node of such a line is laid out
    // from scratch, as in a fresh tree, and the line again from its previous
    // result until it stops moving: ascent plus descent, the size CSS and
    // Yoga 1 give. A percentage offset inside the line can feed its size back
    // into its baseline, which the repetition settles. Only scopes with
    // baseline alignment pay for any of this.
    const lines: LayoutRecord[] = [];
    for (const scope of scopes)
      for (const record of scope)
        if (!hidden.has(record) && isBaselineLine(record)) lines.push(record);
    for (const line of lines)
      for (let index = line.index; index < line.end; index++) {
        const record = this.order[index];
        if (hidden.has(record)) continue;
        const parent = record.parent;
        if (record.rect && parent) {
          // With legacy stretch, a baseline pass can read prior geometry
          // after dirtiness clears Yoga's cache. Detaching clears that geometry.
          const childIndex = parent.direct.indexOf(record);
          parent.node.removeChild(record.node);
          parent.node.insertChild(record.node, childIndex);
        }
        if (record === line || parent) this.invalidate(record);
      }
    solve();
    if (lines.length) {
      let previous = baselineGeometry(lines);
      for (let pass = 0; pass < maxBaselinePasses; pass++) {
        for (const line of lines) this.invalidate(line);
        solve();
        const next = baselineGeometry(lines);
        if (sameGeometry(previous, next)) break;
        previous = next;
      }
    }
    // A boundary's own size and position cannot have changed. Yoga's copy of
    // its position is not meaningful after a calculation that started there.
    for (const scope of scopes)
      for (const record of boundaries ? scope.slice(1) : scope) this.read(record, hidden);
    this.changed = false;
    this.full = false;
    this.dirt.clear();
  }

  /** Work out how the cache quirks and display:none apply to one record. */
  private classify(record: LayoutRecord, hidden: Set<LayoutRecord>): void {
    const above = record.parent ?? record.owner;
    if (
      record !== this.root &&
      ((above && hidden.has(above)) || record.input.style.display === "none")
    ) {
      hidden.add(record);
      record.shelved = record.parent ? record.parent.shelved : !!record.owner;
      if (!record.shelved) record.zeroed = true;
    }
    // Zeroing also leaves a defined zero flex basis, which old Yoga keeps
    // even when the node is dirty. Detaching resets a node's whole layout.
    else if (record.zeroed && record.parent) {
      const owner = record.parent.node;
      const index = record.parent.direct.indexOf(record);
      owner.removeChild(record.node);
      owner.insertChild(record.node, index);
      record.zeroed = false;
    }
    if (!hidden.has(record)) {
      record.shelved = false;
      // Not zeroed and not attached: nothing was reset, and nothing needs to be.
      if (record.parent) record.zeroed = false;
    }
    record.hidden = hidden.has(record);
  }

  /** Whether the record's parent lines it up with its siblings by baseline. */
  private alignedByBaseline(record: LayoutRecord): boolean {
    const { parent } = record;
    if (!parent || record.input.style.position === "absolute") return false;
    const align = record.input.style.alignSelf;
    return (
      align === "baseline" ||
      ((align == null || align === "auto") && parent.input.style.alignItems === "baseline")
    );
  }

  /**
   * The child a node's baseline comes from: the first one aligned by baseline,
   * else the first in flow. Old Yoga does not skip display:none children.
   */
  private baselineChild(record: LayoutRecord): LayoutRecord | undefined {
    let first: LayoutRecord | undefined;
    for (const child of record.direct) {
      if (child.input.style.position === "absolute") continue;
      if (this.alignedByBaseline(child)) return child;
      first ??= child;
    }
    return first;
  }

  /** Copy Yoga's solved rectangle into the record, noting a change. */
  private read(record: LayoutRecord, hidden: ReadonlySet<LayoutRecord>): void {
    if (hidden.has(record)) {
      if (record.rect !== zeroRect) this.moved.add(record);
      record.rect = zeroRect;
      return;
    }
    const layout = record.node.getComputedLayout();
    const x = layout.left,
      y = layout.top;
    const previous = record.rect;
    if (
      previous?.x !== x ||
      previous.y !== y ||
      previous.width !== layout.width ||
      previous.height !== layout.height
    ) {
      record.rect = { x, y, width: layout.width, height: layout.height };
      this.moved.add(record);
    }
  }

  /** Mark one node dirty, so Yoga lays it out again in the next calculation. */
  private invalidate(record: LayoutRecord): void {
    this.changed = true;
    if (record.measuring) {
      record.node.markDirty();
      record.measured = false;
      return;
    }
    // Only measured nodes accept markDirty. Copying a reset style and then
    // the same style back changes nothing but leaves the node dirty.
    this.scratch.reset();
    record.node.copyStyle(this.scratch);
    this.buildStyle(record.input.style, record.viewport);
    record.node.copyStyle(this.scratch);
  }
}

/** The records below a retained one, depth first. A frozen record's own children are
 * not attached to Yoga, so they are not in the layout order. */
function describeFamily(root: LayoutRecord): NonNullable<LayoutRecord["family"]> {
  const all: LayoutRecord[] = [],
    attached: LayoutRecord[] = [];
  const visit = (record: LayoutRecord, inOrder: boolean) => {
    for (const child of record.direct) {
      all.push(child);
      if (inOrder) attached.push(child);
      visit(child, inOrder && !child.frozen);
    }
  };
  visit(root, true);
  return { all, attached };
}

/** Whether the node's style sets a margin on any edge. */
function hasMargin(record: LayoutRecord): boolean {
  const style = record.input.style;
  return MARGIN_SUFFIXES.some((suffix) => {
    const value = style[`margin${suffix}`];
    return value != null && value !== 0;
  });
}

/** Whether Yoga lays this container out as a baseline line: from its own
 * alignItems or any in-flow child's alignSelf, display:none children and
 * overridden alignItems included. */
function isBaselineLine(record: LayoutRecord): boolean {
  return (
    record.input.text == null &&
    (record.input.style.alignItems === "baseline" ||
      record.direct.some(
        (child) =>
          child.input.style.position !== "absolute" && child.input.style.alignSelf === "baseline",
      ))
  );
}

/** Calculations of baseline lines after the first; see FlexLayoutTree.calculate. */
const maxBaselinePasses = 8;

/** Each baseline line's size and its children's offsets, in order. */
function baselineGeometry(lines: readonly LayoutRecord[]): number[] {
  const values: number[] = [];
  for (const line of lines) {
    const layout = line.node.getComputedLayout();
    values.push(layout.width, layout.height);
    for (const child of line.direct) {
      const offset = child.node.getComputedLayout();
      values.push(offset.left, offset.top);
    }
  }
  return values;
}

function sameGeometry(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++)
    if (!(Math.abs(a[index] - b[index]) < 1e-6)) return false;
  return true;
}

/** An absolute boundary's own size as the owner size of its calculation. */
function ownerSize(value: unknown): number {
  return typeof value === "number" ? value : Number.NaN;
}

function sameRecords(a: readonly LayoutRecord[], b: readonly LayoutRecord[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}

/** Lays out one tree with a temporary {@link FlexLayoutTree}. */
export function calculateFlexLayout(
  input: LayoutInput,
  viewport: { width: number; height: number },
  measureText?: TextMeasure,
) {
  const tree = new FlexLayoutTree();
  try {
    return tree.layout(input, viewport, measureText);
  } finally {
    tree.dispose();
  }
}
