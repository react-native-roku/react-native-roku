import type { FlexLayoutTree } from "../../layout/flexLayout";
import { sameStyle } from "../../layout/layoutReuse";
import type { PreparedFieldCache } from "../../layout/preparedFields";
import { layoutText } from "../../layout/textLayout";
import {
  canSubmitFocusPresentation,
  hasGeneratedSceneFields,
  plainBackgroundLayout,
  trySubmitFocusPresentation,
  type FocusPresentationWrite,
  type SceneRoot,
  type SceneTreeElement,
} from "../../renderer/SceneRoot";
import type { SceneGraphPort } from "../../scene/sceneGraph.types";
import { automaticFocusPresentation } from "../automaticFocusPresentation";
import { directionalFocusTarget } from "../directionalFocus";
import type { NativeHostContextValue } from "../nativeHostContext";
import type { NativeRootOptions } from "../nativeRoot.types";
import { rokuColor } from "../styleSheet";
import type { FocusDirection, NativeOverrides } from "./nativeOverrides";
import {
  emptyStyle,
  noStyleKeys,
  textIndependentLabel,
  wrappingLabelPlan,
  type CommittedPlacements,
  type RootLifetime,
} from "./placementWalk";
import { systemAllowsInput } from "./publication";
import type { RasterLeases } from "./textRasters";

export interface FocusContext {
  readonly port: SceneGraphPort;
  readonly options: NativeRootOptions;
  readonly lifetime: RootLifetime;
  readonly committed: CommittedPlacements;
  readonly overrides: NativeOverrides;
  readonly preparedFields: PreparedFieldCache;
  readonly layoutTree: FlexLayoutTree;
  readonly rasters: RasterLeases;
  readonly root: () => SceneRoot;
  readonly whenCommitted: () => Promise<void>;
}

/**
 * Native focus requests. A request is sent only while its target is placed,
 * visible, focusable and outside a blocking modal; a newer request or input
 * cancellation supersedes it. Only a device observation confirms focus.
 *
 * A request whose target is not yet eligible (layout effects can still see the
 * previous native eligibility, and field preparation may still be pending) is
 * retried when each later commit is published, before that publication's
 * onLayout callbacks, and a last time once native commits settle.
 */
export function createFocusRequests(context: FocusContext) {
  const { port, options, lifetime, committed } = context;
  let request = 0;
  let admitted = 0;
  const allowed = () => systemAllowsInput(options);
  const deferred = new Set<() => void>();

  const requestFocus: NativeHostContextValue["requestFocus"] = (id, view, isCurrent, origin) => {
    if (lifetime.retired || !allowed()) return;
    const generation = ++request;
    const eligible = () => {
      const placement = committed.placements.get(id);
      return !lifetime.retired &&
        generation >= admitted &&
        context.rasters.settled &&
        allowed() &&
        isCurrent?.() !== false &&
        (!view || placement?.view === view) &&
        placement?.modalBlocked !== true &&
        placement?.visible !== false &&
        placement?.focusable !== false
        ? placement?.handle.nativeRef
        : undefined;
    };
    const submit = () => {
      const ref = eligible();
      if (!ref) return;
      deferred.delete(submit);
      // Refused attempts cannot cancel a held press or supersede an admitted
      // request. Fence input only when a native command can actually be sent.
      admitted = generation;
      options.input?.requestFocus(id, origin, (from, confirm) => {
        const previous = from ? committed.placements.get(from)?.handle.nativeRef : undefined;
        if (eligible() !== ref) return;
        port.sampleFocus?.(previous && previous !== ref ? [ref, previous] : [ref], (observed) => {
          if (eligible() !== ref) return;
          const observedID = observed === ref ? id : from;
          if (
            observedID &&
            committed.placements.get(observedID)?.handle.nativeRef === observed &&
            options.input?.isTargetEnabled(observedID)
          )
            confirm(observedID);
        });
      });
      // Input cancellation callbacks may retire this root or request focus again.
      if (generation !== admitted || eligible() !== ref) return;
      // Only a device observation may acknowledge focus ownership.
      if (origin !== "directional" || !submitDirectionalPresentation(context, id))
        port.batch(() => port.set(ref, "gainFocus", true));
    };
    if (eligible()) submit();
    else {
      // Layout effects can still see the previous native eligibility. Recheck
      // after attachment, modal dismissal and asynchronous text preparation.
      deferred.add(submit);
      void context.whenCommitted().then(
        () => {
          if (deferred.delete(submit)) submit();
        },
        () => {
          deferred.delete(submit);
        },
      );
    }
  };

  return {
    requestFocus,
    /** Supersede every pending request, for input cancellation or suspension. */
    fence() {
      admitted = ++request;
      deferred.clear();
    },
    /** Retry waiting requests after a commit was published. A modal can lose
     * native focus as soon as its tree detaches, so the return target must not
     * wait for the application's layout callbacks. */
    retryDeferred() {
      for (const submit of [...deferred]) submit();
    },
    /** Move focus in a direction from the input's navigation target. */
    navigate(direction: FocusDirection): boolean {
      const id = options.input?.navigationFocusID;
      if (!id || !options.input?.isTargetEnabled(id)) return false;
      const placement = committed.placements.get(id);
      const override = context.overrides.focusTarget(id, direction);
      const tag = override ? override.tag : placement?.focusTargets?.[direction];
      if (tag === null) return true;
      if (tag === undefined) {
        if (!placement) return false;
        const target = directionalFocusTarget(
          placement.global,
          direction,
          committed.placements,
          (candidate) => candidate !== id && options.input?.isTargetEnabled(candidate) === true,
        );
        if (!target) return false;
        requestFocus(target, undefined, undefined, "directional");
        return true;
      }
      const target = committed.placedTags.get(tag);
      if (!target || !options.input?.isTargetEnabled(target)) return false;
      if (target !== id) requestFocus(target, undefined, undefined, "directional");
      return true;
    },
  };
}

/**
 * Early presentation of a directional focus move between two committed
 * Pressables: swap their plain background colors and write the focused title
 * of a label whose new geometry is known: a fixed-size label, or a label with
 * a fixed width and automatic height alone in a fixed-size box (it also gets
 * its new height and line count). The ordinary React render that follows owns
 * the final fields.
 */
function submitDirectionalPresentation(context: FocusContext, id: string): boolean {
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
    !context.rasters.settled ||
    !context.overrides.empty ||
    !canSubmitFocusPresentation(context.root())
  )
    return false;
  const background = (node: SceneTreeElement) =>
    node.children.find(
      (child): child is SceneTreeElement =>
        child.kind === "element" && child.props.layout === plainBackgroundLayout,
    );
  const oldPaint = background(old),
    nextPaint = background(next);
  if (
    !oldPaint ||
    !nextPaint ||
    oldPaint.hidden ||
    nextPaint.hidden ||
    !hasGeneratedSceneFields(oldPaint) ||
    !hasGeneratedSceneFields(nextPaint)
  )
    return false;
  // An explicit presentation wins. Otherwise a style function that differs only
  // in background color is asked for its two colors, once per function. This
  // comes after every cheap check so a move that cannot be presented never
  // calls application code.
  const from = presentationOf(old);
  const to = from ? presentationOf(next) : undefined;
  if (!from || !to) return false;
  const oldColor = rokuColor(from.restingColor),
    nextColor = rokuColor(to.focusedColor);
  if (
    oldPaint.props.fields?.color !== rokuColor(from.focusedColor) ||
    nextPaint.props.fields?.color !== rokuColor(to.restingColor)
  )
    return false;
  const writes: FocusPresentationWrite[] = [
    { node: oldPaint, fields: { color: oldColor } },
    { node: nextPaint, fields: { color: nextColor } },
  ];
  if (to.label) {
    const placement = committed.placements.get(to.label.nativeID);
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
      return false;
    const prepared = context.preparedFields.retained(label, walk.bases.get(label));
    if (!prepared?.font || options.text.preparedFieldFont?.(style) !== prepared.font) return false;
    const metrics = options.text.metrics(style);
    if (!Object.is(metrics.lineHeight, prepared.lineHeight)) return false;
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
      return false;
    const planned = layoutText(
      to.label.text,
      style,
      metrics,
      fixed ? placement.local.width : rect.width,
      Number(props.lines ?? 0),
      label.props.layout?.ellipsizeMode,
      // React's commit lays out this same text next. Keep the layout for it.
      true,
    );
    writes.push({
      node: label,
      fields: fixed
        ? { text: planned.text, numLines: planned.lines.length }
        : {
            text: planned.text,
            numLines: planned.lines.length,
            height: Math.fround(planned.height),
          },
    });
  }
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

function presentationOf(node: SceneTreeElement) {
  const layout = node.props.layout;
  return layout?.focusPresentation ?? automaticFocusPresentation(layout?.view);
}
