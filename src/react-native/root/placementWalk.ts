import type { LayoutRect, LayoutStyle } from "../../layout/flexLayout";
import { captureStyle, type LayoutStyleSnapshot } from "../../layout/layoutReuse";
import type { PreparedFieldCache } from "../../layout/preparedFields";
import type { RetainedFontMetrics } from "../../layout/textLayout";
import { inlineTextRuns } from "../../layout/inlineText";
import {
  hasGeneratedSceneFields,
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
export interface PlacementWalk {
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
  };
  retained?: RetainedPlacement;
}

export interface CommittedProps {
  readonly style?: LayoutStyleSnapshot;
  readonly lines: unknown;
}

export const noStyleKeys: ReadonlySet<string> = new Set();

export function snapshotOf(element: SceneTreeElement): CommittedProps {
  return {
    style: captureStyle(element.props.layout?.style ?? emptyStyle, noStyleKeys),
    lines: element.props.layout?.numberOfLines,
  };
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

export function retainPlacementInputs(
  elements: Iterable<readonly [SceneTreeElement, LayoutStyle]>,
  bases: ReadonlyMap<SceneTreeElement, SceneFields>,
  preparedFields: PreparedFieldCache,
  text: RetainedFontMetrics,
): RetainedPlacement | undefined {
  const readLineHeight = text.readRetainedFontLineHeight;
  if (!readLineHeight) return undefined;
  const fonts = new Map<SceneNodeRef, number>();
  for (const [element, style] of elements) {
    const prepared = preparedFields.retained(element, bases.get(element));
    if (!prepared) return undefined;
    if (element.type !== "label") continue;
    const { font, lineHeight } = prepared;
    // Coercions and variant collections stay on the ordinary font resolution path.
    if (
      !font ||
      lineHeight === undefined ||
      fontStyleKeys.some((key) => {
        const value = style[key];
        return value != null && typeof value !== "string" && typeof value !== "number";
      })
    )
      return undefined;
    fonts.set(font, lineHeight);
  }
  return { readLineHeight: readLineHeight.bind(text), text, fonts };
}

export function hasLocalPlacement(node: SceneTreeElement): boolean {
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
  if (node.type === "poster") return layout === plainImageLayout;
  if (
    typeof layout?.id !== "string" ||
    layout.resource ||
    layout.decoration ||
    layout.paintWrapper ||
    layout.textRaster ||
    layout.maskReadiness != null
  )
    return false;
  const semantics = layout.accessibility;
  return (
    !semantics ||
    (!semantics.modal && !semantics.labelledBy.length && !semantics.describedBy.length)
  );
}

export function indexPlacementParents(
  fields: ReadonlyMap<SceneTreeElement, SceneFields>,
  readyFonts: boolean,
): PlacementParents | undefined {
  const parents = new Map<SceneTreeElement, PlacementAncestor>();
  const record = (node: SceneTreeElement, parent?: SceneTreeElement): PlacementAncestor => ({
    parent,
    pointerEvents: node.props.layout?.pointerEvents,
    importance: node.props.layout?.importantForAccessibility,
    accessibilityElementsHidden: node.props.layout?.accessibilityElementsHidden,
    accessible: node.props.layout?.accessible,
    scrollX: node.props.layout?.scrollTranslation?.[0],
    scrollY: node.props.layout?.scrollTranslation?.[1],
  });
  for (const node of fields.keys()) {
    if (!hasLocalPlacement(node) || (node.type === "label" && !readyFonts)) return undefined;
    if (!parents.has(node)) parents.set(node, record(node));
    for (const child of node.children)
      if (child.kind === "element" && fields.has(child)) parents.set(child, record(child, node));
  }
  return parents;
}
