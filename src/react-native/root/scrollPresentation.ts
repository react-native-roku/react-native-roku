import type {
  CommittedGeometry,
  NativeCommitRoot,
  PlacementSource,
  SceneFieldWrite,
} from "../../direct/engine.types";
import { trySubmitSceneFields } from "../../renderer/fieldWriter";
import type { SceneTreeElement } from "../../renderer/sceneElements";
import type { NativeOverrides } from "./nativeOverrides";

export interface ScrollLayerOffset {
  readonly id: string;
  readonly scroll: readonly [number, number];
  /** Opacity the next render gives the layer, when that render changes it (a
   * scroll indicator that the scroll makes visible). */
  readonly opacity?: number;
}

export interface ScrollPresentationContext {
  readonly committed: PlacementSource;
  readonly overrides: Pick<NativeOverrides, "empty">;
  readonly root: () => NativeCommitRoot;
}

/**
 * Write the native translation of scrolled layers for an offset the next React
 * render will use, without waiting for that render. A layer's translation is
 * its committed unscrolled translation plus the offset (see the field walk), so
 * it is computed from the committed walk the same way and only when that walk
 * can be trusted: the layer's committed fields must reproduce from its
 * committed offset, no ancestor lets Yoga position scrolled content, and no
 * commit is unfinished. Returns false, having written nothing, when any layer
 * cannot be resolved; the caller then leaves everything to React.
 */
export function presentScrollLayers(
  context: ScrollPresentationContext,
  layers: readonly ScrollLayerOffset[],
): boolean {
  const walk = context.committed.walk;
  if (!walk?.retained || walk.local || !context.overrides.empty) return false;
  const writes: SceneFieldWrite[] = [];
  for (const { id, scroll, opacity } of layers) {
    const node = context.committed.placements.get(id)?.node;
    const translate = node && scrollTranslator(walk, node);
    if (!node || !translate) return false;
    writes.push({
      node,
      fields:
        opacity === undefined
          ? { translation: translate(scroll) }
          : { translation: translate(scroll), opacity },
    });
  }
  return trySubmitSceneFields(context.root(), writes);
}

/**
 * The function that gives a scroll layer's native translation for a scroll
 * offset (negative of the content offset), or undefined when the committed
 * walk cannot be trusted to reproduce it: the layer's committed fields must
 * follow from its committed offset, and no ancestor lets Yoga position scrolled
 * content. Mirrors the field walk, including leaving an unscrolled layer
 * exactly at its solved translation.
 */
export function scrollTranslator(
  walk: CommittedGeometry,
  node: SceneTreeElement,
): ((offset: readonly [number, number]) => readonly [number, number]) | undefined {
  const committedScroll = walk.parents.get(node);
  const base = walk.bases.get(node)?.translation as readonly number[] | undefined;
  const solved = walk.rectangles.get(node);
  const applied = walk.fields.get(node)?.translation as readonly number[] | undefined;
  const authored = node.props.layout?.scrollTranslation;
  if (!committedScroll || !base || !solved || !applied || !authored) return undefined;
  const translate = (offset: readonly [number, number]): readonly [number, number] => {
    if (!offset[0] && !offset[1]) return [base[0], base[1]];
    return [
      base[0] + (Math.fround(solved.x + Math.fround(offset[0])) - solved.x),
      base[1] + (Math.fround(solved.y + Math.fround(offset[1])) - solved.y),
    ];
  };
  const committedTranslation = translate(authored);
  if (
    !Object.is(authored[0], committedScroll.scrollX) ||
    !Object.is(authored[1], committedScroll.scrollY) ||
    !Object.is(committedTranslation[0], applied[0]) ||
    !Object.is(committedTranslation[1], applied[1]) ||
    !visibleOutsideBaseline(walk.parents, node)
  )
    return undefined;
  return translate;
}

/** A hidden layer keeps its unscrolled translation, and Yoga positions scrolled
 * content inside a baseline-aligned ancestor; neither follows the formula. */
function visibleOutsideBaseline(
  parents: CommittedGeometry["parents"],
  node: SceneTreeElement,
): boolean {
  for (let current: SceneTreeElement | undefined = node; current;) {
    const style = current.props.layout?.style;
    if (
      current.hidden === true ||
      style?.display === "none" ||
      style?.alignItems === "baseline" ||
      style?.alignSelf === "baseline"
    )
      return false;
    current = parents.get(current)?.parent;
  }
  return true;
}
