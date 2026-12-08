import type { FlexLayoutTree } from "../../layout/flexLayout";
import { sameStyle } from "../../layout/layoutReuse";
import type { PreparedFieldCache } from "../../layout/preparedFields";
import type { PresentedLabel } from "../../layout/nativeNodeFields";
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

/** The label with this id as the committed tree has it, or undefined when a
 * presentation could not write its text early. Reads no native state except
 * the font's line height through the text provider. */
export function createPresentedLabel(context: PresentedLabelContext) {
  const { options, committed } = context;
  return function presentedLabel(
    walk: PlacementWalk,
    nativeID: string,
  ): PresentedLabel | undefined {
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
  };
}
