import type { FlexLayoutTree } from "../../layout/flexLayout";
import type { PreparedFieldCache } from "../../layout/preparedFields";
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
import type { FocusPresentation, NativeHostContextValue } from "../nativeHostContext";
import type { NativeRootOptions } from "../nativeRoot.types";
import { rokuColor } from "../styleSheet";
import type { FocusDirection, NativeOverrides } from "./nativeOverrides";
import { createLabelPrefetch } from "./labelPrefetch";
import type { CommittedPlacements, RootLifetime } from "./placementWalk";
import { layoutPresentedLabel, presentedLabel } from "./presentedLabel";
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

  /** The card a directional key would move focus to, and whether the key is
   * handled at all. It requests nothing. */
  const destination = (
    id: string,
    direction: FocusDirection,
  ): { handled: boolean; target?: string } => {
    const placement = committed.placements.get(id);
    const override = context.overrides.focusTarget(id, direction);
    const tag = override ? override.tag : placement?.focusTargets?.[direction];
    if (tag === null) return { handled: true };
    if (tag === undefined) {
      if (!placement) return { handled: false };
      const target = directionalFocusTarget(
        placement.global,
        direction,
        committed.placements,
        (candidate) => candidate !== id && options.input?.isTargetEnabled(candidate) === true,
      );
      return target ? { handled: true, target } : { handled: false };
    }
    const target = committed.placedTags.get(tag);
    if (!target || !options.input?.isTargetEnabled(target)) return { handled: false };
    return { handled: true, target: target !== id ? target : undefined };
  };
  const prefetch = createLabelPrefetch({
    options,
    committed,
    preparedFields: context.preparedFields,
    layoutTree: context.layoutTree,
    lifetime,
    overrides: context.overrides,
    rasters: context.rasters,
    root: context.root,
    allowed,
    destination: (id, direction) => destination(id, direction).target,
  });

  const requestFocus: NativeHostContextValue["requestFocus"] = (id, view, isCurrent, origin) => {
    if (lifetime.retired || !allowed()) return;
    prefetch.cancel();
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
      prefetch.cancel();
      admitted = ++request;
      deferred.clear();
    },
    /** Retry waiting requests after a commit was published. A modal can lose
     * native focus as soon as its tree detaches, so the return target must not
     * wait for the application's layout callbacks. */
    retryDeferred() {
      for (const submit of [...deferred]) submit();
      prefetch.schedule();
    },
    /** Stop laying out neighbour titles: a key, commit or unmount came. */
    cancelPrefetch: prefetch.cancel,
    /** Lay out neighbour titles in idle time once focus has settled. */
    schedulePrefetch: prefetch.schedule,
    /** Move focus in a direction from the input's navigation target. */
    navigate(direction: FocusDirection): boolean {
      const id = options.input?.navigationFocusID;
      if (!id || !options.input?.isTargetEnabled(id)) return false;
      const { handled, target } = destination(id, direction);
      if (target) requestFocus(target, undefined, undefined, "directional");
      return handled;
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
    const plan = presentedLabel(context, walk, to.label.nativeID);
    if (!plan) return false;
    // Idle prefetching asks the paragraph cache for the same layout.
    const planned = layoutPresentedLabel(plan, to.label.text);
    writes.push({
      node: plan.node,
      fields: plan.fixed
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

/** The colors and title a focus move uses for this Pressable. Explicit colors
 * win; otherwise they come from its style function, and a title given without
 * colors is added to those. */
function presentationOf(node: SceneTreeElement): FocusPresentation | undefined {
  const layout = node.props.layout;
  const given = layout?.focusPresentation;
  if (given?.focusedColor !== undefined && given.restingColor !== undefined)
    return given as FocusPresentation;
  const derived = automaticFocusPresentation(layout?.view);
  return derived && given?.label ? { ...derived, label: given.label } : derived;
}
