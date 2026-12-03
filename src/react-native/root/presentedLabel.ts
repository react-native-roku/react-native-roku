import type { FlexLayoutTree, LayoutStyle } from "../../layout/flexLayout";
import { sameStyle } from "../../layout/layoutReuse";
import type { PreparedFieldCache } from "../../layout/preparedFields";
import { layoutText, type TextLayout, type TextMetrics } from "../../layout/textLayout";
import type { SceneTreeElement } from "../../renderer/SceneRoot";
import type { NativeRootOptions } from "../nativeRoot.types";
import {
  emptyStyle,
  noStyleKeys,
  textIndependentLabel,
  wrappingLabelPlan,
  type CommittedPlacements,
  type PlacementWalk,
} from "./placementWalk";

/** What a presented label needs from its root. */
export interface PresentedLabelContext {
  readonly options: NativeRootOptions;
  readonly committed: CommittedPlacements;
  readonly preparedFields: PreparedFieldCache;
  readonly layoutTree: FlexLayoutTree;
}

/**
 * A committed label that a focus presentation can write a new text into, and
 * the inputs of that text's layout. Key time and idle prefetching both lay out
 * through `layoutPresentedLabel`, so they ask the paragraph cache the same
 * question.
 */
export interface PresentedLabel {
  readonly node: SceneTreeElement;
  /** The label is a fixed-size one: its geometry does not depend on its text. */
  readonly fixed: boolean;
  readonly style: LayoutStyle;
  readonly metrics: TextMetrics;
  readonly width: number;
  readonly lines: number;
  readonly ellipsizeMode: NonNullable<SceneTreeElement["props"]["layout"]>["ellipsizeMode"];
}

/** The label with this id as the committed tree has it, or undefined when a
 * presentation could not write its text early. Reads no native state except
 * the font's line height through the text provider. */
export function presentedLabel(
  context: PresentedLabelContext,
  walk: PlacementWalk,
  nativeID: string,
): PresentedLabel | undefined {
  const { options, committed } = context;
  const placement = committed.placements.get(nativeID);
  const label = placement?.node;
  const props = label && walk.snapshots.get(label);
  const rect = label && walk.rectangles.get(label);
  const style = label?.props.layout?.style ?? emptyStyle;
  if (
    !label ||
    !placement ||
    placement.visible === false ||
    placement.modalBlocked ||
    !props?.style ||
    !rect ||
    !sameStyle(style, props.style, noStyleKeys) ||
    !Object.is(label.props.layout?.numberOfLines, props.lines)
  )
    return undefined;
  const prepared = context.preparedFields.retained(label, walk.bases.get(label));
  const painted = walk.fields.get(label);
  if (
    !prepared?.font ||
    options.text.preparedFieldFont?.(style) !== prepared.font ||
    !painted ||
    painted.font !== prepared.font ||
    painted.width !== prepared.fields.width ||
    painted.height !== prepared.fields.height
  )
    return undefined;
  const metrics = options.text.metrics(style);
  if (!Object.is(metrics.lineHeight, prepared.lineHeight)) return undefined;
  const measured = context.layoutTree.measured(label);
  // A label with a fixed height keeps its geometry whatever its text. A
  // wrapping label also gets the height its new line count will have, and
  // only when nothing but the label can change.
  const fixed = textIndependentLabel(label, style, rect, measured);
  if (
    !fixed &&
    !wrappingLabelPlan(
      label,
      style,
      rect,
      measured,
      walk,
      typeof style.lineHeight === "number" ? style.lineHeight : metrics.lineHeight,
      prepared.fields.numLines,
    )
  )
    return undefined;
  return {
    node: label,
    fixed,
    style,
    metrics,
    width: fixed ? placement.local.width : rect.width,
    lines: Number(props.lines ?? 0),
    ellipsizeMode: label.props.layout?.ellipsizeMode,
  };
}

/** Lay out `text` for the label. The result stays in the font's paragraph
 * cache for the commit that follows a presentation, and for the next visit. */
export function layoutPresentedLabel(label: PresentedLabel, text: string): TextLayout {
  return layoutText(
    text,
    label.style,
    label.metrics,
    label.width,
    label.lines,
    label.ellipsizeMode,
    // React's commit lays out this same text next. Keep the layout for it.
    true,
  );
}
