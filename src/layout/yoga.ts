import { startupMark } from "../scene/performanceTrace";
// The vendored build with its float-bit helpers inlined (scripts/derive-yoga.mjs):
// the same layout, about 15% faster on Roku's interpreter.
import loadYoga from "./yogaAssembly.inlined.mjs";

/**
 * The raw Yoga 2.0.1 surface that {@link FlexLayoutTree} uses. These are the
 * unit-specific methods, not yoga-layout's JavaScript wrapper, which parses
 * every length and dispatches on its unit in each call; the layout code already
 * knows the unit, and on Roku's interpreter that wrapper is measurable work.
 * The derived module (scripts/derive-yoga.mjs) offers exactly these methods, each
 * a direct call to the asm function behind it; build/yoga-flat.test.mjs compares
 * this list to the module.
 */
export interface YogaNode {
  reset(): void;
  copyStyle(other: YogaNode): void;
  setPositionType(value: number): void;
  setPosition(edge: number, value: number): void;
  setPositionPercent(edge: number, value: number): void;
  setAlignContent(value: number): void;
  setAlignItems(value: number): void;
  setAlignSelf(value: number): void;
  setFlexDirection(value: number): void;
  setFlexWrap(value: number): void;
  setJustifyContent(value: number): void;
  setMargin(edge: number, value: number): void;
  setMarginPercent(edge: number, value: number): void;
  setMarginAuto(edge: number): void;
  setOverflow(value: number): void;
  setDisplay(value: number): void;
  setFlex(value: number): void;
  setFlexBasisAuto(): void;
  setFlexBasis(value: number): void;
  setFlexBasisPercent(value: number): void;
  setFlexGrow(value: number): void;
  setFlexShrink(value: number): void;
  setWidth(value: number): void;
  setWidthPercent(value: number): void;
  setWidthAuto(): void;
  setHeight(value: number): void;
  setHeightPercent(value: number): void;
  setHeightAuto(): void;
  setMinWidth(value: number): void;
  setMinWidthPercent(value: number): void;
  setMinHeight(value: number): void;
  setMinHeightPercent(value: number): void;
  setMaxWidth(value: number): void;
  setMaxWidthPercent(value: number): void;
  setMaxHeight(value: number): void;
  setMaxHeightPercent(value: number): void;
  setAspectRatio(value: number): void;
  setBorder(edge: number, value: number): void;
  setPadding(edge: number, value: number): void;
  setPaddingPercent(edge: number, value: number): void;
  setGap(gutter: number, value: number): void;
  insertChild(child: YogaNode, index: number): void;
  removeChild(child: YogaNode): void;
  getChildCount(): number;
  getChild(index: number): YogaNode;
  getParent(): YogaNode | null;
  setMeasureFunc(callback: unknown): void;
  unsetMeasureFunc(): void;
  markDirty(): void;
  isDirty(): boolean;
  calculateLayout(width: number, height: number, direction: number): void;
  getComputedLayout(): {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  };
  getComputedWidth(): number;
  getComputedPadding(edge: number): number;
  getComputedBorder(edge: number): number;
}
export interface YogaConfig {
  setPointScaleFactor(factor: number): void;
  setUseLegacyStretchBehaviour(enabled: boolean): void;
}
export type YogaMeasure = (
  width: number,
  widthMode: number,
  height: number,
  heightMode: number,
) => { width: number; height: number };

interface YogaLibrary {
  Config: { create(): YogaConfig; destroy(config: YogaConfig): void };
  Node: { createWithConfig(config: YogaConfig): YogaNode; destroy(node: YogaNode): void };
  MeasureCallback: { implement(methods: { measure: YogaMeasure }): unknown };
  HEAP32: Int32Array;
  rnrKnownSizes?: Map<number, { width: number; height: number }>;
  rnrDefaultEdges?: Uint8Array;
}

// The vendored allocator grows the arena and refreshes its views on demand.
export const initialYogaArenaBytes = 2 * 1024 * 1024;
startupMark("yoga-load-start");
const lib = loadYoga({ INITIAL_MEMORY: initialYogaArenaBytes }) as unknown as YogaLibrary;
startupMark("yoga-load-end");
export const yogaMemory: Pick<YogaLibrary, "HEAP32" | "rnrKnownSizes" | "rnrDefaultEdges"> = lib;

export function createLayoutConfig(): YogaConfig {
  const config = lib.Config.create();
  // React Native enables StretchFlexBasis. Without it an intrinsic parent can
  // collapse its flexible child even when the viewport has room for its content.
  config.setUseLegacyStretchBehaviour(true);
  config.setPointScaleFactor(0);
  return config;
}

/** The vendored Node* wrapper stores the Yoga node address in its first word. */
export function yogaNodeAddress(node: YogaNode) {
  const wrapper = (node as YogaNode & { L: { N: number } }).L.N;
  return lib.HEAP32[wrapper >> 2];
}

/** Sets a node's measure function through an embind callback, which Yoga owns. */
export function setMeasureFunc(node: YogaNode, measure: YogaMeasure): void {
  node.setMeasureFunc(lib.MeasureCallback.implement({ measure }));
}

const Yoga = {
  Config: lib.Config,
  Node: lib.Node,
  ALIGN_AUTO: 0,
  ALIGN_FLEX_START: 1,
  ALIGN_CENTER: 2,
  ALIGN_FLEX_END: 3,
  ALIGN_STRETCH: 4,
  ALIGN_BASELINE: 5,
  ALIGN_SPACE_BETWEEN: 6,
  ALIGN_SPACE_AROUND: 7,
  DIRECTION_LTR: 1,
  DIRECTION_RTL: 2,
  DISPLAY_FLEX: 0,
  DISPLAY_NONE: 1,
  EDGE_LEFT: 0,
  EDGE_TOP: 1,
  EDGE_RIGHT: 2,
  EDGE_BOTTOM: 3,
  EDGE_START: 4,
  EDGE_END: 5,
  EDGE_HORIZONTAL: 6,
  EDGE_VERTICAL: 7,
  EDGE_ALL: 8,
  GUTTER_COLUMN: 0,
  GUTTER_ROW: 1,
  FLEX_DIRECTION_COLUMN: 0,
  FLEX_DIRECTION_COLUMN_REVERSE: 1,
  FLEX_DIRECTION_ROW: 2,
  FLEX_DIRECTION_ROW_REVERSE: 3,
  JUSTIFY_FLEX_START: 0,
  JUSTIFY_CENTER: 1,
  JUSTIFY_FLEX_END: 2,
  JUSTIFY_SPACE_BETWEEN: 3,
  JUSTIFY_SPACE_AROUND: 4,
  JUSTIFY_SPACE_EVENLY: 5,
  MEASURE_MODE_UNDEFINED: 0,
  MEASURE_MODE_EXACTLY: 1,
  MEASURE_MODE_AT_MOST: 2,
  OVERFLOW_VISIBLE: 0,
  OVERFLOW_HIDDEN: 1,
  OVERFLOW_SCROLL: 2,
  POSITION_TYPE_STATIC: 0,
  POSITION_TYPE_RELATIVE: 1,
  POSITION_TYPE_ABSOLUTE: 2,
  WRAP_NO_WRAP: 0,
  WRAP_WRAP: 1,
  WRAP_WRAP_REVERSE: 2,
} as const;
export default Yoga;
