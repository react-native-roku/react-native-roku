import type { SceneTreeElement } from "../../renderer/sceneElements";
import type { FocusScrollSource } from "../nativeLayout";
import type { PreparedScrollRange } from "./focusTable";
import type { TVFocusScrollTarget } from "../nativeHostContext";
import type { CommittedGeometry } from "../../direct/engine.types";
import { scrollTranslator } from "./scrollPresentation";
import { identityAffine, nestedMaskSpace, sceneWorld, type Affine } from "../../layout/affine";

/**
 * Where a focus move places a scroll layer, either at one prepared translation
 * or within the bounds that keep a measured control visible.
 * The render thread applies them with the focus move; the ScrollView applies
 * the same plan when JavaScript follows (see `reveal` in scrollView.ts), so its
 * state, `onScroll` and the committed layout end up where the render thread put
 * the layer.
 */
export interface ScrollAlignment {
  readonly layer: SceneTreeElement;
  readonly translation: readonly [number, number];
  readonly scrollRange?: PreparedScrollRange;
}

/** Plan answers for a geometry, kept per plan so a screen of equal rows asks once. */
type Answer = ReturnType<FocusScrollSource["plan"]>;
const answers = new WeakMap<object, Map<string, Answer>>();
const ANSWER_LIMIT = 128;

function planned(plan: FocusScrollSource["plan"], target: TVFocusScrollTarget): Answer {
  let known = answers.get(plan);
  if (!known) answers.set(plan, (known = new Map()));
  const key = `${target.horizontal}|${target.start}|${target.size}|${target.viewport}|${target.content}|${target.offset}`;
  if (known.has(key)) return known.get(key);
  if (known.size >= ANSWER_LIMIT) known.clear();
  let answer: Answer;
  try {
    answer = plan(target);
  } catch {
    // The plan belongs to the application; a throw leaves the move to JavaScript.
  }
  known.set(key, answer);
  return answer;
}

/**
 * The layout rectangle of `node` in the coordinates of `layer`'s content: the
 * solved rectangles of the nodes between them added up, with the committed
 * scroll of any nested layer among them. The target's own focus scale is not
 * included. Undefined when `layer` is not an ancestor or a rectangle is missing.
 */
export function contentExtent(
  walk: CommittedGeometry,
  node: SceneTreeElement,
  layer: SceneTreeElement,
): { x: number; y: number; width: number; height: number } | undefined {
  const own = walk.rectangles.get(node);
  if (!own) return undefined;
  let x = 0,
    y = 0;
  for (let at: SceneTreeElement | undefined = node; at;) {
    if (at === layer) return { x, y, width: own.width, height: own.height };
    const rect = walk.rectangles.get(at);
    if (!rect) return undefined;
    const scroll = at.props.layout?.scrollTranslation;
    x += rect.x + (scroll?.[0] ?? 0);
    y += rect.y + (scroll?.[1] ?? 0);
    at = walk.parents.get(at)?.parent;
  }
  return undefined;
}

/**
 * The translation each planned scroll layer around `node` would have once
 * `node` has focus. Layers are visited from the innermost out, each asked with
 * the target's extent in its own content; a layer whose plan answers
 * `undefined`, or whose committed translation cannot be reproduced, is left
 * to JavaScript. Offsets are not clamped to the scrollable range: a runway the
 * application adds later is JavaScript's to catch up with.
 */
export function scrollAlignments(
  walk: CommittedGeometry,
  node: SceneTreeElement,
  mode: "native" | "request" = "native",
): ScrollAlignment[] {
  const own = walk.rectangles.get(node);
  const result: ScrollAlignment[] = [];
  let hasFocusHandler = false;
  if (!own) return result;
  let x = 0,
    y = 0;
  for (let at: SceneTreeElement | undefined = node; at;) {
    if (mode === "request" && !hasFocusHandler) {
      const binding = at.props.layout?.focusEvents;
      const handlers = typeof binding === "function" ? binding() : binding;
      hasFocusHandler = !!(handlers?.onFocus || handlers?.onFocusCapture);
    }
    const rect = walk.rectangles.get(at);
    if (!rect) return result;
    const scroll = at.props.layout?.scrollTranslation;
    x += rect.x + (scroll?.[0] ?? 0);
    y += rect.y + (scroll?.[1] ?? 0);
    const parent: SceneTreeElement | undefined = walk.parents.get(at)?.parent;
    const source = parent?.props.layout?.focusScroll;
    const committed = parent?.props.layout?.scrollTranslation;
    // A screen may use its focus handler to position a plain scroller. Give it
    // the first write even when the visibility range happens to collapse at an edge.
    if (
      parent &&
      source &&
      committed &&
      (mode === "native" || (source.inferred && (!hasFocusHandler || source.inferred === "snap")))
    ) {
      const extents = source.extents();
      const horizontal = source.horizontal;
      if (
        extents &&
        (!source.inferred || (extents.viewport > 0 && extents.content > extents.viewport))
      ) {
        const answer = planned(source.plan, {
          horizontal,
          start: horizontal ? x : y,
          size: horizontal ? own.width : own.height,
          viewport: extents.viewport,
          content: extents.content,
          offset: (horizontal ? -committed[0] : -committed[1]) || 0,
        });
        const translate = scrollTranslator(walk, parent);
        if (answer !== undefined && translate) {
          const atOffset = (offset: number) =>
            translate(horizontal ? [-offset, committed[1]] : [committed[0], -offset]);
          if (typeof answer === "number") {
            if (Number.isFinite(answer))
              result.push({ layer: parent, translation: atOffset(Math.max(0, answer)) });
          } else {
            const [minimum, maximum] = answer;
            // A JS focus request can precede the report of an earlier native
            // scroll. Only a single known destination is safe to submit there.
            if (mode === "native" && !masksUnder(walk, parent)) {
              const axis = horizontal ? 0 : 1;
              const origin = translate(committed);
              result.push({
                layer: parent,
                translation: origin,
                scrollRange: {
                  axis,
                  min: atOffset(maximum)[axis],
                  max: atOffset(minimum)[axis],
                  origin,
                },
              });
            } else if (minimum === maximum) {
              // A fixed displacement also gives any nested masks an exact offset.
              result.push({ layer: parent, translation: atOffset(minimum) });
            }
          }
        }
      }
    }
    at = parent;
  }
  return result;
}

/** A mask's offset once the scroll layers around a focus target have moved. */
export interface NestedMaskShift {
  readonly mask: SceneTreeElement;
  readonly maskOffset: readonly [number, number];
}

/** The masks a layer's scroll moves from the outermost mask's origin, with the
 * scale from the layer's parent to that mask's space. */
interface LayerMasks {
  readonly scale: readonly [number, number];
  readonly masks: readonly SceneTreeElement[];
}
const layerMasks = new WeakMap<CommittedGeometry, Map<SceneTreeElement, LayerMasks | null>>();

function masksUnder(walk: CommittedGeometry, layer: SceneTreeElement): LayerMasks | null {
  let known = layerMasks.get(walk);
  if (!known) layerMasks.set(walk, (known = new Map()));
  const cached = known.get(layer);
  if (cached !== undefined) return cached;
  let result: LayerMasks | null = null;
  const ancestors: SceneTreeElement[] = [];
  for (let at = walk.parents.get(layer)?.parent; at; at = walk.parents.get(at)?.parent)
    ancestors.push(at);
  let outermost = -1;
  ancestors.forEach((node, index) => {
    if (node.type === "maskGroup") outermost = index;
  });
  if (outermost >= 0) {
    let world: Affine = identityAffine,
      root: Affine | undefined;
    for (let index = ancestors.length - 1; index >= 0; index--) {
      const fields = walk.fields.get(ancestors[index]);
      if (!fields) {
        known.set(layer, null);
        return null;
      }
      world = sceneWorld(world, fields);
      if (index === outermost) root = world;
    }
    const space = root && nestedMaskSpace(root, world);
    if (space) {
      const masks: SceneTreeElement[] = [];
      const visit = (node: SceneTreeElement) => {
        RNR_DIRECT: if (node === layer && walk.relativeMasks) {
          masks.push(...walk.relativeMasks(layer));
          return;
        }
        for (const child of node.children)
          if (child.kind === "element") {
            if (child.type === "maskGroup") masks.push(child);
            visit(child);
          }
      };
      visit(layer);
      if (masks.length) result = { scale: [space.scaleX, space.scaleY], masks };
    }
  }
  known.set(layer, result);
  return result;
}

/**
 * The offsets of the masks that the planned scrolls move relative to a mask
 * outside them. A Roku places a nested mask from the outermost mask's origin
 * (see fieldWalk), so a render-thread scroll between the two leaves the inner
 * mask behind unless it is written in the same transaction. A mask inside
 * several moving layers moves by all of them.
 */
export function nestedMaskShifts(
  walk: CommittedGeometry,
  alignments: readonly ScrollAlignment[],
): NestedMaskShift[] {
  const shifts = new Map<SceneTreeElement, [number, number]>();
  for (const { layer, translation } of alignments) {
    const committed = walk.fields.get(layer)?.translation as readonly number[] | undefined;
    if (!committed) continue;
    const dx = translation[0] - committed[0],
      dy = translation[1] - committed[1];
    if (!dx && !dy) continue;
    const under = masksUnder(walk, layer);
    if (!under) continue;
    for (const mask of under.masks) {
      const shift = shifts.get(mask) ?? [0, 0];
      shift[0] += dx * under.scale[0];
      shift[1] += dy * under.scale[1];
      shifts.set(mask, shift);
    }
  }
  const result: NestedMaskShift[] = [];
  for (const [mask, [dx, dy]] of shifts) {
    const offset = walk.fields.get(mask)?.maskOffset as readonly number[] | undefined;
    if (offset) result.push({ mask, maskOffset: [offset[0] + dx, offset[1] + dy] });
  }
  return result;
}
