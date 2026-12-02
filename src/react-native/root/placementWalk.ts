import { YOGA_STYLE_KEYS, type LayoutRect, type LayoutStyle } from "../../layout/flexLayout";
import { captureStyle, type LayoutStyleSnapshot } from "../../layout/layoutReuse";
import type { PreparedFieldCache } from "../../layout/preparedFields";
import type { RetainedFontMetrics } from "../../layout/textLayout";
import { inlineTextRuns } from "../../layout/inlineText";
import { keepsPreparedFields } from "../../layout/preparedFields";
import { labelText } from "../../layout/nativeNodeFields";
import {
  hasGeneratedSceneFields,
  isRasterText,
  plainBackgroundLayout,
  plainImageLayout,
  type SceneTreeElement,
} from "../../renderer/SceneRoot";
import type { SceneFields, SceneNodeRef } from "../../scene/sceneGraph.types";
import type { NativePlacement } from "../nativeHostContext";

/** Lifetime of one native root: retirement and the latest placement publication. */
export interface RootLifetime {
  retired: boolean;
  publication: number;
}

/** Placements and walk state of the last applied native commit. */
export interface CommittedPlacements {
  placements: Map<string, NativePlacement>;
  placedTags: Map<number, string>;
  walk?: PlacementWalk;
  readonly deliveredLayouts: Map<string, NativePlacement>;
}

export interface PlacementAncestor extends PlacementScroll {
  parent?: SceneTreeElement;
  pointerEvents: unknown;
  importance: unknown;
  accessibilityElementsHidden: unknown;
  accessible: unknown;
}
export interface PlacementScroll {
  scrollX?: number;
  scrollY?: number;
}
export type PlacementParents = Map<SceneTreeElement, PlacementAncestor>;
/**
 * What a hidden subtree keeps while it is hidden: the plan of its descendants
 * from when it was last planned visible, as a covered native screen keeps its
 * nodes and their last fields. Nothing below the root is laid out, planned or
 * rasterized while the root is hidden and nothing below it has changed; when it
 * is shown with the same geometry, this plan applies again as it was.
 */
export interface PreservedSubtree {
  /** The elements below the root, parents first. */
  readonly elements: readonly SceneTreeElement[];
  readonly fields: ReadonlyMap<SceneTreeElement, SceneFields>;
  readonly bases: ReadonlyMap<SceneTreeElement, SceneFields>;
  readonly rectangles: ReadonlyMap<SceneTreeElement, LayoutRect>;
  readonly snapshots: ReadonlyMap<SceneTreeElement, CommittedProps>;
  readonly labels: ReadonlyMap<SceneTreeElement, string>;
  /** The placements as planned visible, and the same as they are while hidden. */
  readonly placements: ReadonlyMap<string, NativePlacement>;
  readonly hiddenPlacements: ReadonlyMap<string, NativePlacement>;
  readonly callbacks: readonly LayoutDelivery[];
  /** The root's own placement when the subtree was planned visible. */
  readonly root: NativePlacement;
  /** The root's solved rectangle, committed props and inherited context at that plan. */
  readonly rootRect: LayoutRect;
  readonly rootStyle?: LayoutStyleSnapshot;
  readonly rootContext: PlacementAncestor;
  /** Line heights of the fonts the plan was made with. */
  readonly fonts: ReadonlyMap<SceneNodeRef, number>;
  /** The mutation stamp the plan was made at: nothing below the root changed since. */
  readonly plannedAt: number;
  /** The root is hidden in the walk that carries this: its descendants are not laid out. */
  readonly hidden: boolean;
  /**
   * The plan was made while the root was hidden, so it has zero geometry: it stays
   * as long as the root does, and is no plan to show. What was kept visible below
   * it is in `inner`, for when the root is shown.
   */
  readonly plannedHidden?: boolean;
  readonly inner?: ReadonlyMap<SceneTreeElement, PreservedSubtree>;
  /** A mask group below the root places its mask from the outer mask's origin. */
  readonly hasMask: boolean;
}

export interface PlacementWalk {
  /** The mutation stamp this walk was planned at (see `subtreeUnchangedSince`). */
  plannedAt?: number;
  /** Hidden subtrees whose last visible plan is kept, by root. */
  preserved?: ReadonlyMap<SceneTreeElement, PreservedSubtree>;
  rectangles: ReadonlyMap<SceneTreeElement, LayoutRect>;
  viewport: { readonly width: number; readonly height: number };
  /** Props of every laid-out element when the walk was planned. */
  snapshots: Map<SceneTreeElement, CommittedProps>;
  callbacks: readonly LayoutDelivery[];
  fields: Map<SceneTreeElement, SceneFields>;
  bases: Map<SceneTreeElement, SceneFields>;
  parents: PlacementParents;
  contentLabels: Map<SceneTreeElement, string>;
  local?: {
    bases: ReadonlyMap<SceneTreeElement, SceneFields>;
    labels: ReadonlyMap<SceneTreeElement, string>;
    visited: ReadonlySet<SceneTreeElement>;
    scrollChanges?: ReadonlyMap<SceneTreeElement, PlacementScroll>;
    snapshots: ReadonlyMap<SceneTreeElement, CommittedProps>;
    /** Elements added to and removed from the tree, with the parents of what was added. */
    edit?: StructureEdit;
  };
  retained?: RetainedPlacement;
}

/** What a commit added to the tree and took from it, below elements that stayed. */
export interface StructureEdit {
  /** Parents that gained or lost children, still in the tree. */
  readonly parents: readonly SceneTreeElement[];
  /** Every element that was added, and every one the committed walk knew that was removed. */
  readonly inserted: readonly SceneTreeElement[];
  readonly removed: readonly SceneTreeElement[];
  /** Elements that changed and are not in the tree: they came and went in commits still in flight. */
  readonly detached: readonly SceneTreeElement[];
  /** All of it is paint that follows its parent: nothing is laid out or placed. */
  readonly paintOnly: boolean;
}

export interface CommittedProps {
  readonly style?: LayoutStyleSnapshot;
  readonly lines: unknown;
  /** The text a bitmap shows; text bitmaps are measured and drawn from it. */
  readonly text?: string;
}

export const noStyleKeys: ReadonlySet<string> = new Set();

export function snapshotOf(element: SceneTreeElement): CommittedProps {
  return {
    style: captureStyle(element.props.layout?.style ?? emptyStyle, noStyleKeys),
    lines: element.props.layout?.numberOfLines,
    ...(isRasterText(element) ? { text: labelText(element) } : {}),
  };
}

/** Text of several styles: a one-line mixed label, a paragraph or a mixed bitmap. */
export function isMixedText(element: SceneTreeElement): boolean {
  return (
    element.type === "multiStyleLabel" ||
    element.type === "inlineText" ||
    !!element.props.layout?.inlineRaster
  );
}

/** Inputs besides text and style that text measurement depends on. */
export function textMeasureKey(element: SceneTreeElement) {
  const inline =
    element.type === "multiStyleLabel" ||
    element.type === "inlineText" ||
    !!element.props.layout?.inlineRaster;
  return {
    type: element.type,
    lines: element.props.layout?.numberOfLines,
    raster: element.props.layout?.inlineRaster,
    runs: inline ? inlineTextRuns(element) : undefined,
  };
}

/**
 * The identity of an element in the committed placements. It is the element's
 * `nativeID`, except for a view whose `nativeID` another mounted view already
 * had: that one is placed and given its SceneGraph node id under a suffixed id,
 * so the first view keeps the id that relations and `findNodeHandle` use.
 */
export const duplicateIds = new WeakMap<SceneTreeElement, string>();
export const placementId = (element: SceneTreeElement): string | undefined =>
  duplicateIds.get(element) ?? (element.props.layout?.id as string | undefined);

export const isElement = (child: SceneTreeElement["children"][number]): child is SceneTreeElement =>
  child.kind === "element";

export function sameFieldValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((value, index) => Object.is(value, b[index]))
  );
}

export type LayoutDelivery = {
  id: string;
  rect: LayoutRect;
  callback: (event: unknown) => void;
};

export function sameRect(a: LayoutRect | undefined, b: LayoutRect): boolean {
  return a?.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export interface RetainedPlacement {
  readLineHeight(font: SceneNodeRef): number;
  text: RetainedFontMetrics;
  fonts: ReadonlyMap<SceneNodeRef, number>;
}

export const emptyStyle: LayoutStyle = {};
export const fontStyleKeys = [
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "fontVariant",
] as const;

/** A fixed-size label whose geometry Yoga produced without measuring its
 * text, so new text needs no layout. */
export function textIndependentLabel(
  label: SceneTreeElement,
  style: LayoutStyle,
  rect: LayoutRect,
  measured: boolean,
) {
  return (
    label.type === "label" &&
    !measured &&
    typeof style.width === "number" &&
    style.width > 0 &&
    typeof style.height === "number" &&
    style.height > 0 &&
    rect.width === Math.fround(style.width) &&
    rect.height === Math.fround(style.height)
  );
}

const isAutoDimension = (value: unknown) => value == null || value === "auto";
const isFixedDimension = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

/**
 * A plain label with a fixed width and automatic height, alone in flow inside
 * a fixed-size box, so a text change can change only the label's own height,
 * line count and text. Returns false for anything whose geometry could depend
 * on more than that: another in-flow sibling, a box that aligns, wraps or
 * reverses its content, baseline alignment above the label, or any label style
 * that Yoga reads besides its width.
 *
 * `lineHeight` is the line height that text layout uses for this label. The
 * committed geometry must agree with the single formula the new height comes
 * from (lines times line height); otherwise the label is not predictable.
 */
export function wrappingLabelPlan(
  label: SceneTreeElement,
  style: LayoutStyle,
  rect: LayoutRect,
  measured: boolean,
  walk: PlacementWalk,
  lineHeight: number,
  committedLines: unknown,
): boolean {
  const layout = label.props.layout;
  if (
    label.type !== "label" ||
    !measured ||
    layout?.textRaster ||
    layout?.inlineRaster ||
    label.children.some((child) => child.kind !== "text") ||
    !isFixedDimension(style.width) ||
    rect.width !== Math.fround(style.width) ||
    !isAutoDimension(style.height) ||
    style.transform != null ||
    style.transformOrigin != null ||
    (style.letterSpacing != null && style.letterSpacing !== 0) ||
    typeof committedLines !== "number" ||
    !(lineHeight > 0) ||
    rect.height !== Math.fround(Math.max(1, committedLines) * lineHeight)
  )
    return false;
  for (const key of Object.getOwnPropertyNames(style))
    if (key !== "width" && style[key] !== undefined && YOGA_STYLE_KEYS.has(key)) return false;
  const box = walk.parents.get(label)?.parent;
  const boxStyle = box?.props.layout?.style ?? emptyStyle;
  const boxRect = box && walk.rectangles.get(box);
  if (
    !box ||
    !boxRect ||
    !isFixedDimension(boxStyle.width) ||
    !isFixedDimension(boxStyle.height) ||
    boxRect.width !== Math.fround(boxStyle.width) ||
    boxRect.height !== Math.fround(boxStyle.height) ||
    (boxStyle.flexDirection != null && boxStyle.flexDirection !== "column") ||
    (boxStyle.justifyContent != null && boxStyle.justifyContent !== "flex-start") ||
    (boxStyle.flexWrap != null && boxStyle.flexWrap !== "nowrap")
  )
    return false;
  for (const child of box.children) {
    if (child.kind !== "element" || child === label) continue;
    const props = child.props.layout;
    // Decorations and resources are not laid out; absolute children do not
    // take part in the box's flow.
    if (props?.decoration || props?.resource) continue;
    if (props?.paintWrapper || props?.style?.position !== "absolute") return false;
  }
  // Yoga derives a baseline from a node's first in-flow child, which is the
  // label here, so baseline alignment anywhere above could move the box.
  for (
    let node: SceneTreeElement | undefined = label;
    node;
    node = walk.parents.get(node)?.parent
  ) {
    const nodeStyle = node.props.layout?.style;
    if (nodeStyle?.alignItems === "baseline" || nodeStyle?.alignSelf === "baseline") return false;
  }
  return true;
}

export function retainPlacementInputs(
  elements: Iterable<readonly [SceneTreeElement, LayoutStyle]>,
  bases: ReadonlyMap<SceneTreeElement, SceneFields>,
  preparedFields: PreparedFieldCache,
  text: RetainedFontMetrics,
): RetainedPlacement | undefined {
  const readLineHeight = text.readRetainedFontLineHeight;
  if (!readLineHeight) return undefined;
  const fonts = new Map<SceneNodeRef, number>();
  // Coercions and variant collections stay on the ordinary font resolution path.
  const plainFont = (style: LayoutStyle) =>
    !fontStyleKeys.some((key) => {
      const value = style[key];
      return value != null && typeof value !== "string" && typeof value !== "number";
    });
  const readyFont = (style: LayoutStyle) => {
    const font = plainFont(style) ? text.preparedFieldFont?.(style) : undefined;
    if (font) fonts.set(font, text.metrics(style).lineHeight);
    return font !== undefined;
  };
  for (const [element, style] of elements) {
    if (!keepsPreparedFields(element)) {
      // The cache keeps no plan for this node; its fields are planned again
      // whenever it changes. Text still depends on its ready fonts: one for a
      // bitmap, one per run for mixed styles.
      if (isRasterText(element)) {
        if (!readyFont(style)) return undefined;
      } else if (isMixedText(element)) {
        for (const run of inlineTextRuns(element)) if (!readyFont(run.style)) return undefined;
      }
      continue;
    }
    const prepared = preparedFields.retained(element, bases.get(element));
    if (!prepared) return undefined;
    if (element.type !== "label") continue;
    const { font, lineHeight } = prepared;
    if (!font || lineHeight === undefined || !plainFont(style)) return undefined;
    fonts.set(font, lineHeight);
  }
  return { readLineHeight: readLineHeight.bind(text), text, fonts };
}

/** Accessibility that reads or blocks other nodes, so any node's change can
 * change another node's placement. */
export function hasCrossReferences(node: SceneTreeElement): boolean {
  const semantics = node.props.layout?.accessibility;
  return (
    !!semantics &&
    (!!semantics.modal || !!semantics.labelledBy.length || !!semantics.describedBy.length)
  );
}

const paintTypes: ReadonlySet<string> = new Set([
  "RNRAnimatedImage",
  "rectangle",
  "poster",
  "effect",
  "group",
  "maskGroup",
]);

/**
 * Paint the renderer adds to a view (backgrounds, borders, rounded surfaces,
 * resources, mask wrappers). It has no placement or accessibility; its fields
 * come from its own props and its parent's size, and its parent's size can
 * change only when the parent is planned again.
 */
function isOwnedPaint(node: SceneTreeElement): boolean {
  const layout = node.props.layout;
  return (
    !!layout &&
    layout.id === undefined &&
    !layout.accessibility &&
    layout.focusable === undefined &&
    paintTypes.has(node.type) &&
    (!!layout.decoration || !!layout.resource || !!layout.paintWrapper)
  );
}

/**
 * Whether a changed node can be planned from its own props, its rectangle and
 * its ancestors' committed context, without any other node's help.
 */
export function hasLocalPlacement(node: SceneTreeElement): boolean {
  if (isOwnedPaint(node)) return true;
  if (!hasGeneratedSceneFields(node)) return false;
  const layout = node.props.layout;
  if (node.type === "rectangle")
    return (
      layout === plainBackgroundLayout ||
      // A border side follows its parent's rectangle and has no placement.
      (layout?.id === undefined &&
        (layout?.decoration === "Top" ||
          layout?.decoration === "Bottom" ||
          layout?.decoration === "Left" ||
          layout?.decoration === "Right"))
    );
  if (node.type === "poster" && !isRasterText(node)) return layout === plainImageLayout;
  if (
    typeof layout?.id !== "string" ||
    layout.resource ||
    layout.decoration ||
    layout.paintWrapper ||
    (layout.textRaster && !isRasterText(node)) ||
    layout.maskReadiness != null
  )
    return false;
  return !hasCrossReferences(node);
}

/** A node's parent and the inherited state it sees. */
export function placementAncestor(
  node: SceneTreeElement,
  parent?: SceneTreeElement,
): PlacementAncestor {
  return {
    parent,
    pointerEvents: node.props.layout?.pointerEvents,
    importance: node.props.layout?.importantForAccessibility,
    accessibilityElementsHidden: node.props.layout?.accessibilityElementsHidden,
    accessible: node.props.layout?.accessible,
    scrollX: node.props.layout?.scrollTranslation?.[0],
    scrollY: node.props.layout?.scrollTranslation?.[1],
  };
}

/**
 * Records every node's parent and the inherited state it sees. Returns
 * nothing when any node's placement can depend on another node (accessibility
 * relations or a modal), or a label's font is not ready: those trees are
 * planned in full.
 */
export function indexPlacementParents(
  fields: ReadonlyMap<SceneTreeElement, SceneFields>,
  readyFonts: boolean,
): PlacementParents | undefined {
  const parents = new Map<SceneTreeElement, PlacementAncestor>();
  const record = placementAncestor;
  for (const node of fields.keys()) {
    if (hasCrossReferences(node) || (node.type === "label" && !readyFonts)) return undefined;
    if (!parents.has(node)) parents.set(node, record(node));
    for (const child of node.children)
      if (child.kind === "element" && fields.has(child)) parents.set(child, record(child, node));
  }
  return parents;
}
