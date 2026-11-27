import Yoga from "yoga-layout-prebuilt";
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
  ["width", "setWidth"],
  ["height", "setHeight"],
  ["minWidth", "setMinWidth"],
  ["minHeight", "setMinHeight"],
  ["maxWidth", "setMaxWidth"],
  ["maxHeight", "setMaxHeight"],
  ["flexBasis", "setFlexBasis"],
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

function applyStyle(node: Yoga.YogaNode, style: LayoutStyle): void {
  for (const [name, setter] of DIMENSIONS) {
    const authored = style[name];
    if (authored == null) continue;
    const value = dimension(authored, name);
    if (value === "auto") {
      if (name === "width") node.setWidthAuto();
      else if (name === "height") node.setHeightAuto();
      else if (name !== "flexBasis")
        throw new RokuHostError("C03_LAYOUT_VALUE", `${name} does not admit auto`);
      // Styles are applied to a freshly reset node. Its default flex basis is
      // already auto; the old JS setter accepts numbers/percentages but rejects this token.
    } else node[setter](value);
  }
  node.setFlexDirection(enumValue(DIRECTIONS, style.flexDirection ?? "column", "flexDirection"));
  if (style.flex != null) node.setFlex(numeric(style.flex, "flex"));
  if (style.flexGrow != null) node.setFlexGrow(numeric(style.flexGrow, "flexGrow"));
  if (style.flexShrink != null) node.setFlexShrink(numeric(style.flexShrink, "flexShrink"));
  if (style.aspectRatio != null) node.setAspectRatio(numeric(style.aspectRatio, "aspectRatio"));
  if (style.alignItems != null)
    node.setAlignItems(enumValue(ALIGNMENTS, style.alignItems, "alignItems"));
  if (style.alignSelf != null)
    node.setAlignSelf(enumValue(ALIGNMENTS, style.alignSelf, "alignSelf"));
  if (style.alignContent != null)
    node.setAlignContent(enumValue(ALIGNMENTS, style.alignContent, "alignContent"));
  if (style.justifyContent != null)
    node.setJustifyContent(enumValue(JUSTIFY, style.justifyContent, "justifyContent"));
  node.setFlexWrap(
    enumValue(
      {
        nowrap: Yoga.WRAP_NO_WRAP,
        wrap: Yoga.WRAP_WRAP,
        "wrap-reverse": Yoga.WRAP_WRAP_REVERSE,
      },
      style.flexWrap ?? "nowrap",
      "flexWrap",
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
    ),
  );
  if (style.display != null)
    node.setDisplay(
      enumValue({ flex: Yoga.DISPLAY_FLEX, none: Yoga.DISPLAY_NONE }, style.display, "display"),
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
      ),
    );
  for (const [suffix, edge] of Object.entries(EDGES)) {
    const margin = style[`margin${suffix}`];
    if (margin != null) {
      const value = dimension(margin, `margin${suffix}`);
      if (value === "auto") node.setMarginAuto(edge);
      else if (typeof value === "string") node.setMarginPercent(edge, Number.parseFloat(value));
      else node.setMargin(edge, value);
    }
    const padding = style[`padding${suffix}`];
    if (padding != null) node.setPadding(edge, dimension(padding, `padding${suffix}`));
    const border = style[`border${suffix}Width`];
    if (border != null) node.setBorder(edge, numeric(border, `border${suffix}Width`));
  }
  // Resolve shorthand precedence independently of object insertion order.
  // Old Yoga otherwise lets its start/end fallback to EDGE_ALL mask an explicit
  // physical side. RN's inline aliases override start/end, while physical
  // top/bottom override the corresponding block aliases.
  const positions = {
    left: style.left ?? style.insetInline ?? style.inset,
    right: style.right ?? style.insetInline ?? style.inset,
    top: style.top ?? style.insetBlockStart ?? style.insetBlock ?? style.inset,
    bottom: style.bottom ?? style.insetBlockEnd ?? style.insetBlock ?? style.inset,
    start: style.insetInlineStart ?? style.start,
    end: style.insetInlineEnd ?? style.end,
  };
  for (const [name, edge] of Object.entries({
    left: Yoga.EDGE_LEFT,
    right: Yoga.EDGE_RIGHT,
    top: Yoga.EDGE_TOP,
    bottom: Yoga.EDGE_BOTTOM,
    start: Yoga.EDGE_START,
    end: Yoga.EDGE_END,
  })) {
    const value = positions[name as keyof typeof positions];
    if (value != null) node.setPosition(edge, dimension(value, name));
  }
}

function trailingMargin(style: LayoutStyle, edge: "Right" | "Left" | "Top" | "Bottom"): number {
  const axis = edge === "Left" || edge === "Right" ? "Horizontal" : "Vertical";
  const value = style[`margin${edge}`] ?? style[`margin${axis}`] ?? style.margin ?? 0;
  return numeric(value, `margin${edge} with gap`);
}

/** Every style key that {@link applyStyle} or the gap emulation reads. Other keys
 * (paint, transforms, text styling) never change a Yoga node. */
const YOGA_STYLE_KEYS: ReadonlySet<string> = new Set([
  ...DIMENSIONS.map(([name]) => name),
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

/** Margins that a parent's gap emulation adds to one child. */
interface GapMargins {
  readonly edge?: Yoga.YogaEdge;
  readonly margin?: number;
  /** The child sits in a wrapped-gap shim; visible children get both gutters. */
  readonly wrapped?: boolean;
  readonly right?: number;
  readonly bottom?: number;
}
const noGapMargins: GapMargins = {};
const hiddenWrappedMargins: GapMargins = { wrapped: true };
function sameGapMargins(a: GapMargins | undefined, b: GapMargins): boolean {
  return (
    !!a &&
    a.edge === b.edge &&
    a.margin === b.margin &&
    a.wrapped === b.wrapped &&
    a.right === b.right &&
    a.bottom === b.bottom
  );
}

interface WrappedGap {
  readonly gap: number;
  readonly crossGap: number;
  readonly alignItems: unknown;
  readonly justifyContent: unknown;
}

interface WrappedPercentage {
  readonly child: LayoutRecord;
  readonly name: "width" | "minWidth" | "maxWidth" | "flexBasis";
  readonly ratio: number;
  applied?: number;
}

interface LayoutRecord {
  readonly key: object;
  readonly node: Yoga.YogaNode;
  input: LayoutInput;
  /** Pass in which the record was last reached. */
  seen: number;
  /** Yoga style inputs of the last style write; undefined forces a write. */
  yogaStyle?: LayoutStyleSnapshot;
  /** Pass in which the style was last written. */
  written: number;
  /** Pass in which the node's style, children or dirtiness last changed. */
  touched: number;
  /** The record was inside a display:none subtree at the last calculation. */
  hidden: boolean;
  /** The node's own style has a gap, so its children carry gap margins. */
  gapped: boolean;
  /** Old Yoga's cached layout of this node may not be a function of its
   * constraints alone: see {@link FlexLayoutTree.calculate}. */
  uncached: boolean;
  /** A percentage in the node's own style, which resolves against its owner. */
  percentage: boolean;
  /** Position in the last layout order and the end of this node's subtree. */
  index: number;
  end: number;
  gapMargins?: GapMargins;
  viewport?: { readonly width: number; readonly height: number };
  /** Whether the record's own node was set up as a wrapped-gap container. */
  wrappedContainer?: WrappedGap;
  /** Internal row that holds the in-flow children of a wrapped-gap container. */
  shim?: Yoga.YogaNode;
  shimStyle?: WrappedGap;
  /** Yoga children of `node`, after the shim when there is one. */
  direct: LayoutRecord[];
  /** Yoga children of `shim`. */
  wrapped: LayoutRecord[];
  /** Container record and whether this record sits in its shim. */
  parent?: LayoutRecord;
  inShim: boolean;
  percentages: WrappedPercentage[];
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

const EDGE_SUFFIXES = Object.keys(EDGES);
const zeroRect: LayoutRect = Object.freeze({ x: 0, y: 0, width: 0, height: 0 });

/**
 * One Yoga node per layout key, kept across calculations. Only changed styles,
 * child lists and text measurements reach Yoga, so calculateLayout can reuse its
 * own cached results for everything else. Executes asm.js Yoga without assuming
 * Wasm support; its supported subset is explicitly tested.
 */
export class FlexLayoutTree {
  private readonly config = Yoga.Config.create();
  private readonly scratch: Yoga.YogaNode;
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

  constructor() {
    this.config.setPointScaleFactor(0);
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
  ): Map<object, LayoutRect> | undefined {
    const root = this.root;
    if (
      this.disposed ||
      !root ||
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
          (input.text != null) !== record.measuring ||
          record.parent?.gapped ||
          record.gapped ||
          style.gap ||
          style.rowGap ||
          style.columnGap
        )
          return undefined;
        record.input = { ...input, children: record.input.children };
        if (!record.yogaStyle || !sameStyle(style, record.yogaStyle, notYogaKeys))
          this.writeStyle(
            record,
            style,
            record.gapMargins ?? noGapMargins,
            undefined,
            record.viewport,
          );
        if (input.text != null) this.updateMeasurement(record, record.input, false, false);
      }
      if (this.changed) this.calculate(viewport);
      else this.moved.clear();
      return new Map([...this.moved].map((record) => [record.key, record.rect!]));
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
      this.order = [];
      this.measure = measureText;
      // Inherited Object.prototype fields can change any style lookup without
      // changing an own property. Rewrite every style; Yoga ignores equal ones.
      const polluted = !hasOnlyBuiltinObjectPrototypeFields();
      const root = this.visit(input, noGapMargins, { ...viewport }, polluted, !!options.remeasure);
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
      for (const record of this.order) result.set(record.input, record.rect!);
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
    this.scratch.free();
    Yoga.Config.destroy(this.config);
  }

  private createNode(): Yoga.YogaNode {
    const config = this.config;
    flexLayoutStatistics.nodes++;
    return Yoga.Node.createWithConfig(config);
  }

  private visit(
    input: LayoutInput,
    gapMargins: GapMargins,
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
        touched: 0,
        uncached: false,
        percentage: false,
        index: 0,
        end: 0,
        hidden: false,
        gapped: false,
        direct: [],
        wrapped: [],
        inShim: false,
        percentages: [],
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

    // Gap emulation reads the container's own style. It is validated on every
    // pass, after the style itself, in the same order as a fresh tree.
    const direction = String(style.flexDirection ?? "column");
    const horizontal = direction.startsWith("row");
    const authoredGap = style[horizontal ? "columnGap" : "rowGap"] ?? style.gap ?? 0;
    const authoredCrossGap = style[horizontal ? "rowGap" : "columnGap"] ?? style.gap ?? 0;
    const wrapping =
      !!(authoredGap || authoredCrossGap) && style.flexWrap != null && style.flexWrap !== "nowrap";
    const wrapped = wrapping && input.text == null;
    record.gapped = !!(authoredGap || authoredCrossGap);
    const container: WrappedGap | undefined = wrapped
      ? {
          gap: Number(authoredGap),
          crossGap: Number(authoredCrossGap),
          alignItems: style.alignItems,
          justifyContent: style.justifyContent,
        }
      : undefined;

    if (
      polluted ||
      !record.yogaStyle ||
      !sameStyle(style, record.yogaStyle, notYogaKeys) ||
      !sameGapMargins(record.gapMargins, gapMargins) ||
      !sameWrappedGap(record.wrappedContainer, container) ||
      record.viewport?.width !== viewport?.width ||
      record.viewport?.height !== viewport?.height
    )
      this.writeStyle(record, style, gapMargins, container, viewport);

    if (input.text != null) {
      if (input.children.length)
        throw new RokuHostError(
          "C03_TEXT_CHILDREN",
          "Measured text cannot also own layout children",
        );
      if (!this.measure)
        throw new RokuHostError("C04_TEXT_METRICS", "A real text-metric adapter must be supplied");
    }
    const gap = numeric(authoredGap, "gap");
    if (gap < 0) throw new RokuHostError("C03_GAP", "Negative gaps are unsupported");
    const crossGap = numeric(authoredCrossGap, "cross gap");
    if (crossGap < 0) throw new RokuHostError("C03_GAP", "Negative gaps are unsupported");
    if (
      wrapping &&
      (direction !== "row" ||
        style.flexWrap !== "wrap" ||
        (style.alignContent != null && style.alignContent !== "flex-start"))
    )
      throw new RokuHostError(
        "C03_WRAP_GAP",
        "This wrapped-gap direction/alignment requires a modern layout adapter",
      );

    if (input.text != null) {
      this.setChildren(record, [], [], undefined);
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

    const relative = input.children.filter(
      (child) => child.style.position !== "absolute" && child.style.display !== "none",
    );
    const last = relative[relative.length - 1];
    const edge = horizontal
      ? direction.endsWith("reverse")
        ? "Left"
        : "Right"
      : direction.endsWith("reverse")
        ? "Top"
        : "Bottom";
    const direct: LayoutRecord[] = [],
      inner: LayoutRecord[] = [];
    const percentages: WrappedPercentage[] = [];
    for (const child of input.children) {
      const childStyle = child.style;
      if (wrapped && childStyle.position !== "absolute") {
        const margins =
          childStyle.display !== "none"
            ? {
                wrapped: true,
                right: trailingMargin(childStyle, "Right") + gap,
                bottom: trailingMargin(childStyle, "Bottom") + crossGap,
              }
            : hiddenWrappedMargins;
        const childRecord = this.visit(child, margins, undefined, polluted, remeasure);
        inner.push(childRecord);
        for (const name of ["width", "minWidth", "maxWidth", "flexBasis"] as const) {
          const value = childStyle[name];
          if (typeof value === "string" && value.endsWith("%")) {
            const previous = record.percentages.find(
              (entry) => entry.child === childRecord && entry.name === name,
            );
            percentages.push({
              child: childRecord,
              name,
              ratio: Number.parseFloat(value) / 100,
              // A rewritten child style starts from its authored percentage again.
              applied: childRecord.written === this.pass ? undefined : previous?.applied,
            });
          }
        }
      } else {
        const margins =
          !wrapped && gap && child !== last && relative.includes(child)
            ? { edge: EDGES[edge], margin: trailingMargin(childStyle, edge) + gap }
            : noGapMargins;
        direct.push(this.visit(child, margins, undefined, polluted, remeasure));
      }
    }
    record.percentages = percentages;
    this.setChildren(record, direct, inner, container);
    return record;
  }

  /** Build a record's complete Yoga style on the reset scratch node. */
  private buildStyle(
    style: LayoutStyle,
    gapMargins: GapMargins,
    container: WrappedGap | undefined,
    viewport: { width: number; height: number } | undefined,
  ): void {
    const scratch = this.scratch;
    scratch.reset();
    applyStyle(scratch, style);
    if (gapMargins.edge !== undefined) scratch.setMargin(gapMargins.edge, gapMargins.margin!);
    if (gapMargins.right !== undefined) {
      scratch.setMargin(Yoga.EDGE_RIGHT, gapMargins.right);
      scratch.setMargin(Yoga.EDGE_BOTTOM, gapMargins.bottom!);
    }
    if (container) {
      // The public node keeps its padding, border, bounds and clip; the shim
      // row inside it carries the wrapping.
      scratch.setFlexDirection(Yoga.FLEX_DIRECTION_COLUMN);
      scratch.setAlignItems(Yoga.ALIGN_STRETCH);
      scratch.setJustifyContent(Yoga.JUSTIFY_FLEX_START);
    }
    if (viewport) {
      scratch.setWidth(viewport.width);
      scratch.setHeight(viewport.height);
    }
  }

  private writeStyle(
    record: LayoutRecord,
    style: LayoutStyle,
    gapMargins: GapMargins,
    container: WrappedGap | undefined,
    viewport: { width: number; height: number } | undefined,
  ): void {
    // Copying a complete style marks the target dirty only when it differs
    // from the target's current style.
    this.buildStyle(style, gapMargins, container, viewport);
    record.node.copyStyle(this.scratch);
    record.yogaStyle = captureStyle(style, notYogaKeys);
    record.gapMargins = gapMargins;
    record.wrappedContainer = container;
    record.viewport = viewport;
    record.written = this.pass;
    record.touched = this.pass;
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
    // The copied style holds authored wrapped percentages again.
    if (record.parent)
      for (const entry of record.parent.percentages)
        if (entry.child === record) entry.applied = undefined;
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
      record.node.setMeasureFunc((width, widthMode, height, heightMode) => {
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
        return result;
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

  private setChildren(
    record: LayoutRecord,
    direct: LayoutRecord[],
    wrapped: LayoutRecord[],
    container: WrappedGap | undefined,
  ): void {
    const node = record.node;
    if (container) {
      let shim = record.shim;
      if (!shim) {
        shim = record.shim = this.createNode();
        this.detachAll(record);
        node.insertChild(shim, 0);
        this.mark(record, true);
      }
      if (!sameWrappedGap(record.shimStyle, container)) {
        const scratch = this.scratch;
        scratch.reset();
        scratch.setFlexDirection(Yoga.FLEX_DIRECTION_ROW);
        scratch.setFlexWrap(Yoga.WRAP_WRAP);
        scratch.setAlignSelf(Yoga.ALIGN_STRETCH);
        if (container.alignItems != null)
          scratch.setAlignItems(enumValue(ALIGNMENTS, container.alignItems, "alignItems"));
        if (container.justifyContent != null)
          scratch.setJustifyContent(enumValue(JUSTIFY, container.justifyContent, "justifyContent"));
        // Internal content extends by one trailing gutter. Every real child owns
        // a right/bottom gutter, and the negative outer margins remove the last
        // gutter from the measured size. No product JSX wrapper is introduced.
        scratch.setMargin(Yoga.EDGE_RIGHT, -container.gap);
        scratch.setMargin(Yoga.EDGE_BOTTOM, -container.crossGap);
        shim.copyStyle(scratch);
        record.shimStyle = container;
        this.mark(record, true);
      }
    } else if (record.shim) {
      this.detachAll(record);
      const shim = record.shim;
      node.removeChild(shim);
      shim.free();
      record.shim = undefined;
      record.shimStyle = undefined;
      this.mark(record, true);
    }
    if (sameRecords(record.direct, direct) && sameRecords(record.wrapped, wrapped)) return;
    record.touched = this.pass;
    this.mark(record, false);
    const offset = record.shim ? 1 : 0;
    this.reconcile(record, node, record.direct, direct, offset, false);
    if (record.shim) this.reconcile(record, record.shim, record.wrapped, wrapped, 0, true);
    record.direct = direct;
    record.wrapped = wrapped;
  }

  /** Move Yoga children to `next` while keeping unchanged ones attached, so
   * their cached layouts survive. */
  private reconcile(
    record: LayoutRecord,
    owner: Yoga.YogaNode,
    current: readonly LayoutRecord[],
    next: readonly LayoutRecord[],
    offset: number,
    inShim: boolean,
  ): void {
    const wanted = new Set(next);
    const live = current.filter((child) => {
      if (wanted.has(child) && child.parent === record && child.inShim === inShim) return true;
      if (child.parent === record && child.inShim === inShim) {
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
      owner.insertChild(child.node, index + offset);
      live.splice(index, 0, child);
      child.parent = record;
      child.inShim = inShim;
    }
  }

  private detach(child: LayoutRecord): void {
    const parent = child.parent!;
    const owner = child.inShim ? parent.shim! : parent.node;
    owner.removeChild(child.node);
    this.mark(parent, false);
    if (child.inShim) parent.wrapped = parent.wrapped.filter((entry) => entry !== child);
    else parent.direct = parent.direct.filter((entry) => entry !== child);
    child.parent = undefined;
  }

  private detachAll(record: LayoutRecord): void {
    for (const child of record.direct) if (child.parent === record) this.detach(child);
    for (const child of record.wrapped) if (child.parent === record) this.detach(child);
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
    for (const node of record.shim ? [record.shim, record.node] : [record.node]) {
      const parent = node.getParent();
      if (parent) parent.removeChild(node);
      node.free();
    }
    record.shim = undefined;
  }

  private clear(): void {
    const records = [...this.records.values()];
    this.records = new Map();
    this.order = [];
    this.root = undefined;
    this.changed = true;
    this.full = true;
    // Detach every child first so no freed node remains attached to an owner.
    for (const record of records) {
      for (const child of record.wrapped)
        if (child.parent === record) record.shim!.removeChild(child.node);
      for (const child of record.direct)
        if (child.parent === record) record.node.removeChild(child.node);
      record.direct = [];
      record.wrapped = [];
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
      if (record.parent) record.parent.end = Math.max(record.parent.end, record.end);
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
      record.inShim ||
      style.display === "none" ||
      style.aspectRatio != null ||
      !(rect.width === style.width && rect.height === style.height) ||
      !Number.isFinite(style.width) ||
      !Number.isFinite(style.height)
    )
      return false;
    if (style.position === "absolute")
      return (
        record.gapMargins === noGapMargins &&
        !EDGE_SUFFIXES.some((suffix) => style[`margin${suffix}`] != null)
      );
    if (
      Number(style.flexGrow) > 0 ||
      (style.flex != null && style.flex !== 0) ||
      (strict && style.flexShrink != null && style.flexShrink !== 0) ||
      EDGE_SUFFIXES.some((suffix) => style[`margin${suffix}`] === "auto")
    )
      return false;
    for (let at: LayoutRecord | undefined = record; at; at = at.parent)
      if (
        at.input.style.alignSelf === "baseline" ||
        (at !== record && at.input.style.alignItems === "baseline")
      )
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
    // Old Yoga's measurement cache can also hand a text node a size measured
    // under other constraints: an absolute node or one inside an absolute
    // subtree is laid out against sizes the cache does not compare.
    const absoluteText = new Set<LayoutRecord>();
    const underAbsolute = new Set<LayoutRecord>();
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
      if (boundaries)
        for (let up = top.parent; up; up = up.parent)
          if (up.input.style.position === "absolute") {
            underAbsolute.add(top);
            break;
          }
      const scope: LayoutRecord[] = [];
      for (let index = top.index; index < top.end;) {
        const record = this.order[index];
        const wasHidden = record.hidden;
        this.classify(record, hidden, absoluteText, underAbsolute);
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
    // A fresh tree starts every wrapped percentage from its authored value and
    // converges from there. Starting from the previous values can settle on a
    // different fixed point, so each calculation starts over.
    for (const record of scopes.flat())
      for (const entry of record.percentages)
        if (entry.applied != null) {
          entry.applied = undefined;
          this.writeAuthoredStyle(entry.child);
        }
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
    const relative = scopes.flatMap((scope) =>
      scope.filter(
        (record) =>
          (record.uncached || absoluteText.has(record)) && record.parent && !hidden.has(record),
      ),
    );
    // A style write marks a node dirty only when Yoga's style changed.
    for (const record of relative) this.invalidate(record);
    // The same reuse happens for measured text whose parent changed and is
    // laid out again with different constraints.
    for (const scope of scopes)
      for (const record of scope)
        if (
          record.measuring &&
          record.measured &&
          record.parent?.touched === this.pass &&
          !hidden.has(record) &&
          !absoluteText.has(record)
        )
          this.invalidate(record);
    const solve = () => {
      if (boundaries)
        for (const boundary of boundaries)
          // Old Yoga gives an absolute node its own size as the owner size.
          boundary.node.calculateLayout(
            boundary.input.style.width as number,
            boundary.input.style.height as number,
            Yoga.DIRECTION_LTR,
          );
      else this.root!.node.calculateLayout(viewport.width, viewport.height, Yoga.DIRECTION_LTR);
    };
    solve();
    this.convergeWrappedPercentages(solve, scopes.flat(), hidden);
    // A boundary's own size and position cannot have changed. Yoga's copy of
    // its position is not meaningful after a calculation that started there.
    for (const scope of scopes)
      for (const record of boundaries ? scope.slice(1) : scope) this.read(record, hidden);
    this.changed = false;
    this.full = false;
    this.dirt.clear();
  }

  /** Work out how the cache quirks and display:none apply to one record. */
  private classify(
    record: LayoutRecord,
    hidden: Set<LayoutRecord>,
    absoluteText: Set<LayoutRecord>,
    underAbsolute: Set<LayoutRecord>,
  ): void {
    if (
      record.parent &&
      (underAbsolute.has(record.parent) || record.parent.input.style.position === "absolute")
    )
      underAbsolute.add(record);
    if (
      record.measuring &&
      record.measured &&
      (underAbsolute.has(record) || record.input.style.position === "absolute")
    )
      absoluteText.add(record);
    if (
      record !== this.root &&
      ((record.parent && hidden.has(record.parent)) || record.input.style.display === "none")
    )
      hidden.add(record);
    // Zeroing also leaves a defined zero flex basis, which old Yoga keeps
    // even when the node is dirty. Detaching resets a node's whole layout.
    else if (record.hidden && record.parent) {
      const owner = record.inShim ? record.parent.shim! : record.parent.node;
      const index = record.inShim
        ? record.parent.wrapped.indexOf(record)
        : record.parent.direct.indexOf(record) + (record.parent.shim ? 1 : 0);
      owner.removeChild(record.node);
      owner.insertChild(record.node, index);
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
    for (const child of record.shim ? record.wrapped : record.direct) {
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
    const shim = record.inShim ? record.parent!.shim!.getComputedLayout() : undefined;
    const x = layout.left + (shim?.left ?? 0),
      y = layout.top + (shim?.top ?? 0);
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

  /** Percentages refer to the original content box, not the shim's extra
   * trailing gutter. Resolve those constraints and recalculate to convergence. */
  private convergeWrappedPercentages(
    solve: () => void,
    scope: readonly LayoutRecord[],
    hidden: ReadonlySet<LayoutRecord>,
  ): void {
    const percentages = scope.flatMap((record) =>
      hidden.has(record) ? [] : record.percentages.map((entry) => ({ entry, parent: record.node })),
    );
    for (let pass = 0; percentages.length; pass++) {
      let changed = false;
      for (const { entry, parent } of percentages) {
        const width =
          parent.getComputedWidth() -
          parent.getComputedPadding(Yoga.EDGE_LEFT) -
          parent.getComputedPadding(Yoga.EDGE_RIGHT) -
          parent.getComputedBorder(Yoga.EDGE_LEFT) -
          parent.getComputedBorder(Yoga.EDGE_RIGHT);
        const value = Math.max(0, width * entry.ratio);
        if (entry.applied != null && Math.abs(entry.applied - value) < 1e-5) continue;
        entry.applied = value;
        changed = true;
        setWrappedPercentage(entry);
      }
      if (!changed) break;
      if (pass >= 3)
        throw new RokuHostError("C03_WRAP_GAP", "Wrapped percentage constraints did not converge");
      solve();
    }
  }

  /** Mark one node dirty, so Yoga lays it out again in the next calculation. */
  private invalidate(record: LayoutRecord): void {
    this.changed = true;
    record.touched = this.pass;
    if (record.measuring) {
      record.node.markDirty();
      record.measured = false;
      return;
    }
    // Only measured nodes accept markDirty. Copying a reset style and then
    // the same style back changes nothing but leaves the node dirty.
    this.scratch.reset();
    record.node.copyStyle(this.scratch);
    this.writeAuthoredStyle(record);
  }

  /** Write the record's authored style, then any converged wrapped percentage. */
  private writeAuthoredStyle(record: LayoutRecord): void {
    this.buildStyle(
      record.input.style,
      record.gapMargins ?? noGapMargins,
      record.wrappedContainer,
      record.viewport,
    );
    record.node.copyStyle(this.scratch);
    if (record.parent)
      for (const entry of record.parent.percentages)
        if (entry.child === record && entry.applied != null) setWrappedPercentage(entry);
  }
}

function setWrappedPercentage(entry: WrappedPercentage): void {
  const node = entry.child.node,
    value = entry.applied!;
  if (entry.name === "width") node.setWidth(value);
  else if (entry.name === "minWidth") node.setMinWidth(value);
  else if (entry.name === "maxWidth") node.setMaxWidth(value);
  else node.setFlexBasis(value);
}

function sameWrappedGap(a: WrappedGap | undefined, b: WrappedGap | undefined): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.gap === b.gap &&
      a.crossGap === b.crossGap &&
      Object.is(a.alignItems, b.alignItems) &&
      Object.is(a.justifyContent, b.justifyContent))
  );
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
