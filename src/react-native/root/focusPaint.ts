import type {
  CommittedGeometry,
  GeometryElement,
  FocusPresentationWrite,
  PlacementSource,
} from "../../direct/engine.types";
import { layoutPresentedLabel, type PresentedLabel } from "../../layout/nativeNodeFields";
import { styleTransformFields } from "../../layout/transform";
import {
  canSubmitFocusPresentation,
  sameFieldValue,
  trySubmitFocusPresentation,
} from "../../renderer/fieldWriter";
import {
  hasGeneratedSceneFields,
  plainBackgroundLayout,
  type SceneTreeElement,
} from "../../renderer/sceneElements";
import type { SceneNodeRef } from "../../scene/sceneGraph.types";
import { automaticFocusPresentation } from "../automaticFocusPresentation";
import type { FocusPresentation, NativePlacement, TVFocusPresence } from "../nativeHostContext";
import { rokuColor } from "../styleSheet";
import { hintStyleNotPresented } from "./focusHints";
import type { FocusContext } from "./focusRequests";
import type { PreparedWrite, RowShift } from "./focusTable";
import { nestedMaskShifts, scrollAlignments } from "./scrollPlans";

declare const __DEV__: boolean;

function borderEdge(node: SceneTreeElement) {
  const edge = node.props.layout?.decoration;
  return edge === "Top" || edge === "Bottom" || edge === "Left" || edge === "Right"
    ? edge
    : undefined;
}

/** Track by element, since native references have already been released when
 * Direct reports removals. The weak set also covers generated paint IDs that
 * never appear in the placement registry. */
export function createTablePaint<Geometry extends CommittedGeometry>(
  context: FocusContext<Geometry>,
) {
  const { port, committed } = context;
  const referenced = new WeakSet<SceneTreeElement>();
  /** Nodes given an id for the router's writes: a card's background has none. */
  const named = new WeakMap<SceneNodeRef, string>();
  /** Masks are shared by every card in their layer, so their names are their own. */
  const maskNames = new WeakMap<SceneNodeRef, string>();
  let maskSequence = 0;
  // Consecutive cards commonly write the same title. Its font and constraints
  // are constant for one synchronous preparation, even as the text changes.
  let title: { id: string; plan: PresentedLabel | undefined } | undefined;
  const finishTable = () => {
    title = undefined;
  };
  const maskRouterId = (node: SceneTreeElement): string | undefined => {
    referenced.add(node);
    const own = node.props.fields?.id;
    if (typeof own === "string") return own;
    const ref = node.handle.nativeRef;
    if (!ref) return undefined;
    let name = maskNames.get(ref);
    if (!name) {
      name = `rnr-mask:${++maskSequence}`;
      const assigned = name;
      port.batch(() => port.set(ref, "id", assigned));
      maskNames.set(ref, name);
    }
    return name;
  };
  /** The `id` the router finds `node` by, naming it `fallback` when it has none. */
  const routerId = (
    node: SceneTreeElement,
    fallback: string,
    shared = false,
  ): string | undefined => {
    referenced.add(node);
    const own = node.props.fields?.id;
    if (typeof own === "string") return own;
    const ref = node.handle.nativeRef;
    if (!ref) return undefined;
    // A mounted background follows its card's current id. Multiple cards can
    // name the same scrolling layer, so keep the first name for that layer.
    const previous = named.get(ref);
    if (shared && previous) return previous;
    if (previous !== fallback) {
      port.batch(() => port.set(ref, "id", fallback));
      named.set(ref, fallback);
    }
    return fallback;
  };
  /**
   * What the router writes as focus moves onto or off a card: the same colors,
   * opacity, scale and title a directional key presents early, and the Views
   * its presence names, here absolute values because the router does not know
   * the state a card is leaving. A card whose move cannot be presented gets no
   * writes and React's commit paints it. The table requests titles for the
   * current control, its neighbours and the bounded horizontal paths.
   */
  const tableWrites = (id: string, detail: "full" | "plain") => {
    const walk = committed.walk;
    const node = committed.placements.get(id)?.node;
    // The router may cache the focus target even if it has no paint.
    if (node) referenced.add(node);
    if (!node || !walk?.retained || !context.paint.settled || !context.overrides.empty)
      return undefined;
    const presence = presenceOf(node);
    const presentation = presentationOf(node);
    // Where each planned scroll layer around the card goes once it has focus.
    const alignments = scrollAlignments(walk, node);
    if (!presentation && !presence.length && !alignments.length) return undefined;
    const prepared = (writes: readonly FocusPresentationWrite[]) => {
      const result: PreparedWrite[] = [];
      for (const { node: target, fields } of writes) {
        const edge = borderEdge(target);
        const name = routerId(target, edge ? `${id}#paint-${edge}` : `${id}#paint`);
        if (name) result.push({ node: name, fields: fields as PreparedWrite["fields"] });
      }
      return result;
    };
    try {
      const lose: FocusPresentationWrite[] = [];
      const card = presentation && cardWrites(walk, node, presentation, true, lose);
      // A failed transform also invalidates any earlier background write.
      if (!card) lose.length = 0;
      const gain = card ?? [];
      if (presence.length) {
        const extra = presenceWrites(committed, walk, presence, true, lose);
        if (extra) gain.push(...extra);
      }
      const label = presentation?.label;
      if (detail === "full" && label) {
        if (!title || title.id !== label.nativeID)
          title = { id: label.nativeID, plan: context.presentedLabel(walk, label.nativeID) };
        if (title.plan) gain.push(titleWrite(title.plan, label.text));
      }
      const scrolled: PreparedWrite[] = [];
      let rowShift: RowShift | undefined;
      let horizontal = false;
      for (const { layer, translation, scrollRange } of alignments) {
        const name = routerId(layer, `${id}#scroll`, true);
        if (!name) continue;
        const source = layer.props.layout?.focusScroll;
        if (source?.horizontal) {
          // Project just one exact translation along the screen x axis.
          // A range, rotation or a second horizontal layer makes it ambiguous.
          const world = layer.publishedPlacement?.parent?.publishedPlacement?.world;
          const current = walk.fields.get(layer)?.translation;
          const ref = layer.handle.nativeRef;
          rowShift = undefined;
          if (
            !horizontal &&
            !scrollRange &&
            !source.inferred &&
            ref &&
            world &&
            world[1] === 0 &&
            Array.isArray(current) &&
            translation[1] === current[1]
          ) {
            const dx = (translation[0] - current[0]) * world[0];
            if (dx && Number.isFinite(dx)) rowShift = { id: ref.id, dx };
          }
          horizontal = true;
        }
        scrolled.push(
          scrollRange
            ? { node: name, fields: {}, scrollRange }
            : { node: name, fields: { translation } },
        );
      }
      // Masks nested under a mask outside a moving layer are placed from that
      // mask's origin, so they move with the layer only if written too.
      for (const { mask, maskOffset } of nestedMaskShifts(walk, alignments)) {
        const maskName = maskRouterId(mask);
        if (maskName) scrolled.push({ node: maskName, fields: { maskOffset } });
      }
      const preparedGain = prepared(gain);
      if (scrolled.length) preparedGain.push(...scrolled);
      return {
        ...(rowShift ? { rowShift } : {}),
        ...(preparedGain.length ? { gain: preparedGain } : {}),
        ...(lose.length ? { lose: prepared(lose) } : {}),
      };
    } catch {
      // A transform the commit would report is left to the commit.
      return undefined;
    }
  };
  return { tableWrites, referenced, finishTable };
}

/** Draw a covered opener at its requested appearance when a native transfer
 * brings it back. Its old handle and every named presence must still denote the
 * same physical controls. A newer observation or a rejected request reconciles
 * the preview through the same field writer as a directional move. */
export function returnPaint(
  committed: PlacementSource,
  id: string,
  pending?: (id: string) => NativePlacement | undefined,
) {
  const target = (pending?.(id) ?? committed.placements.get(id))?.node;
  const walk = committed.walk;
  if (!target || !walk || committed.placements.get(id)?.node !== target) return;
  try {
    const presence = presenceOf(target);
    if (
      pending &&
      presence.length &&
      presence.some((p) => pending(p.nativeID)?.node !== committed.placements.get(p.nativeID)?.node)
    )
      return;
    const presentation = presentationOf(target);
    const gain = presentation ? cardWrites(walk, target, presentation, true) : [];
    if (!gain) return;
    if (presence.length) {
      const visible = presenceWrites(committed, walk, presence, true);
      if (!visible) return;
      gain.push(...visible);
    }
    if (gain.length) return { target, writes: gain };
  } catch {
    // Invalid authored paint is diagnosed by the normal commit.
  }
}

/**
 * Early presentation of a directional focus move between two committed
 * Pressables: swap their plain background colors, opacity and scale, and write
 * the focused title of a label whose new geometry is known: a fixed-size
 * label, or a label with a fixed width and automatic height alone in a
 * fixed-size box (it also gets its new height and line count). The ordinary
 * React render that follows owns the final fields.
 */
export function submitDirectionalPresentation<Geometry extends CommittedGeometry>(
  context: FocusContext<Geometry>,
  id: string,
): boolean {
  const { options, lifetime, committed } = context;
  const planPublication = lifetime.publication;
  const walk = committed.walk;
  const source = options.input?.focusedID;
  const old = source ? committed.placements.get(source)?.node : undefined;
  const next = committed.placements.get(id)?.node;
  if (
    !old ||
    !next ||
    !walk?.retained ||
    !context.overrides.empty ||
    !canSubmitFocusPresentation(context.root())
  )
    return false;
  const writes = context.paint.settled ? (directionalPaint(context, walk, old, next) ?? []) : [];
  const alignments = scrollAlignments(walk, next, "request");
  for (const { layer, translation } of alignments) {
    const current = walk.fields.get(layer)?.translation as readonly number[] | undefined;
    if (current?.[0] !== translation[0] || current?.[1] !== translation[1])
      writes.push({ node: layer, fields: { translation } });
  }
  for (const { mask, maskOffset } of nestedMaskShifts(walk, alignments))
    writes.push({ node: mask, fields: { maskOffset } });
  if (!writes.length) return false;
  return (
    lifetime.publication === planPublication &&
    trySubmitFocusPresentation(
      context.root(),
      next,
      writes,
      () => options.input?.focusRequestPending === true,
    )
  );
}

/** Appearance fields that can be painted with this request using the committed layout. */
function directionalPaint<Geometry extends CommittedGeometry>(
  context: FocusContext<Geometry>,
  walk: Geometry,
  old: SceneTreeElement,
  next: SceneTreeElement,
): FocusPresentationWrite[] | undefined {
  const { committed } = context;
  // An explicit presentation wins. Otherwise a style function that differs only
  // in background or border color, opacity and scale is asked for both states, once per
  // function. This comes after every cheap check so a move that cannot be
  // presented never calls application code.
  const from = presentationOf(old);
  const to = from && presentationOf(next);
  const painted = from !== undefined && to !== undefined;
  const fromPresence = presenceOf(old);
  const toPresence = presenceOf(next);
  if (!painted && !fromPresence.length && !toPresence.length) {
    if (typeof __DEV__ !== "undefined" && __DEV__) {
      // Both cards decide whether the move is early, so a development build asks
      // the card gaining focus as well, to name its reason too.
      if (!from) {
        hintStyleNotPresented(old, "losing");
        presentationOf(next);
      }
      hintStyleNotPresented(next, "gaining");
    }
    return undefined;
  }
  const writes: FocusPresentationWrite[] = [];
  try {
    if (painted) {
      const losing = cardWrites(walk, old, from, false);
      const gaining = losing && cardWrites(walk, next, to, true);
      if (!gaining) return undefined;
      writes.push(...losing, ...gaining);
    }
    if (fromPresence.length) {
      const left = presenceWrites(committed, walk, fromPresence, false);
      if (!left) return undefined;
      writes.push(...left);
    }
    if (toPresence.length) {
      const arrived = presenceWrites(committed, walk, toPresence, true);
      if (!arrived) return undefined;
      writes.push(...arrived);
    }
  } catch {
    // A transform the commit would report is left to the commit.
    return undefined;
  }
  if (!writes.length && !to?.label) return undefined;
  if (to?.label) {
    const plan = context.presentedLabel(walk, to.label.nativeID);
    if (!plan) return undefined;
    // Idle prefetching asks the paragraph cache for the same layout.
    writes.push(titleWrite(plan, to.label.text));
  }
  return writes;
}

function titleWrite(plan: PresentedLabel, text: string) {
  const planned = layoutPresentedLabel(plan, text);
  const fields = { text: planned.text, numLines: planned.lines.length };
  return {
    node: plan.node,
    fields: plan.fixed
      ? fields
      : { ...fields, height: plan.paintHeight?.(planned.height) ?? Math.fround(planned.height) },
  };
}

/**
 * The writes that move one card to its focused (`gaining`) or resting look, or
 * undefined when the card cannot be presented: a field the presentation changes
 * is not committed in the state the card is leaving, so the commit would not
 * agree with the write. The values come from the same functions the commit
 * uses to turn a style into native fields. The router needs both absolute
 * states. Supply `reverse` to collect the opposite state in the same pass
 * and discard both sets of writes if the card cannot be presented.
 */
function cardWrites(
  walk: CommittedGeometry,
  node: GeometryElement,
  presentation: FocusPresentation,
  gaining: boolean,
  reverse?: FocusPresentationWrite[],
): FocusPresentationWrite[] | undefined {
  const strict = !reverse;
  const writes: FocusPresentationWrite[] = [];
  const leaving = gaining ? presentation.resting : presentation.focused;
  const arriving = gaining ? presentation.focused : presentation.resting;
  if (presentation.focusedColor !== undefined && presentation.restingColor !== undefined) {
    const paint = node.children.find(
      (child): child is SceneTreeElement =>
        child.kind === "element" && child.props.layout === plainBackgroundLayout,
    );
    if (!paint || paint.hidden || !hasGeneratedSceneFields(paint)) return undefined;
    const committedColor = rokuColor(
      gaining ? presentation.restingColor : presentation.focusedColor,
    );
    if (strict && paint.props.fields?.color !== committedColor) return undefined;
    reverse?.push({ node: paint, fields: { color: committedColor } });
    writes.push({
      node: paint,
      fields: { color: rokuColor(gaining ? presentation.focusedColor : presentation.restingColor) },
    });
  }
  if (presentation.border) {
    const { focused, resting } = presentation.border;
    const before = gaining ? resting : focused;
    const after = gaining ? focused : resting;
    let edges = 0;
    for (const child of node.children) {
      if (child.kind !== "element") continue;
      if (!borderEdge(child)) continue;
      if (
        child.hidden ||
        !hasGeneratedSceneFields(child) ||
        (strict && child.props.fields?.color !== before)
      )
        return undefined;
      reverse?.push({ node: child, fields: { color: before } });
      writes.push({ node: child, fields: { color: after } });
      edges++;
    }
    if (edges !== 4) return undefined;
  }
  if (leaving && arriving) {
    const committed = walk.fields.get(node);
    if (!committed) return undefined;
    const fields: Record<string, number | readonly number[]> = {};
    const previous: typeof fields | undefined = reverse ? {} : undefined;
    if (leaving.opacity !== undefined && arriving.opacity !== undefined) {
      if (strict && !Object.is(committed.opacity, leaving.opacity)) return undefined;
      fields.opacity = arriving.opacity;
      if (previous) previous.opacity = leaving.opacity;
    }
    if (leaving.transform && arriving.transform) {
      const rect = node.rect;
      if (!rect) return undefined;
      const before = styleTransformFields(leaving, rect);
      const after = styleTransformFields(arriving, rect);
      if (!before || !after) return undefined;
      for (const field of ["scale", "rotation", "scaleRotateCenter"] as const) {
        if (strict && !sameFieldValue(committed[field], before[field])) return undefined;
        fields[field] = after[field] as number | readonly number[];
        if (previous) previous[field] = before[field] as number | readonly number[];
      }
    }
    if (Object.keys(fields).length) {
      writes.push({ node, fields });
      if (previous && reverse) reverse.push({ node, fields: previous });
    }
  }
  return writes;
}

/**
 * The writes that give the Views a Pressable's presence names their focused or
 * resting values. Strictly they are refused (undefined) unless the View is
 * committed in the state it is leaving, as for a card's own opacity.
 */
function presenceWrites(
  committed: PlacementSource,
  walk: CommittedGeometry,
  presences: readonly TVFocusPresence[],
  gaining: boolean,
  reverse?: FocusPresentationWrite[],
): FocusPresentationWrite[] | undefined {
  const strict = !reverse;
  const writes: FocusPresentationWrite[] = [];
  for (const presence of presences) {
    const node = committed.placements.get(presence.nativeID)?.node;
    if (!node) {
      if (strict) return undefined;
      continue;
    }
    const fields: { opacity?: number; visible?: boolean } = {};
    const previous: typeof fields | undefined = reverse ? {} : undefined;
    if (presence.opacity) {
      const { focused, resting } = presence.opacity;
      if (strict && !Object.is(walk.fields.get(node)?.opacity, gaining ? resting : focused))
        return undefined;
      fields.opacity = gaining ? focused : resting;
      if (previous) previous.opacity = gaining ? resting : focused;
    }
    if (presence.visible) {
      const { focused, resting } = presence.visible;
      fields.visible = gaining ? focused : resting;
      if (previous) previous.visible = gaining ? resting : focused;
    }
    if (Object.keys(fields).length) {
      writes.push({ node, fields });
      if (previous && reverse) reverse.push({ node, fields: previous });
    }
  }
  return writes;
}

const noPresence: readonly TVFocusPresence[] = [];

/** The Views whose presence follows this Pressable's focus. */
function presenceOf(node: SceneTreeElement): readonly TVFocusPresence[] {
  const given = node.props.layout?.focusPresentation?.presence;
  if (given === undefined) return noPresence;
  return Array.isArray(given) ? given : [given as TVFocusPresence];
}

/** The colors and title a focus move uses for this Pressable. Explicit colors
 * win; otherwise they come from its style function, and a title given without
 * colors is added to those. */
function presentationOf(node: SceneTreeElement): FocusPresentation | undefined {
  const layout = node.props.layout;
  const given = layout?.focusPresentation;
  if (given?.focusedColor !== undefined && given.restingColor !== undefined)
    return given as FocusPresentation;
  const derived = automaticFocusPresentation(layout?.view, given);
  return derived && given?.label ? { ...derived, label: given.label } : derived;
}
