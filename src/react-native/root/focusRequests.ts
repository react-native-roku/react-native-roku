import { collectionSpace, type CollectionSpace } from "../nativeLayout";
import type { LayoutRect } from "../../layout/flexLayout";
import { styleTransformFields } from "../../layout/transform";
import type {
  CommittedGeometry,
  FocusHandover,
  FocusPresentationWrite,
  NativeCommitRoot,
  PlacementSource,
  RootLifetime,
} from "../../direct/engine.types";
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
import type { SceneFields, SceneGraphPort, SceneNodeRef } from "../../scene/sceneGraph.types";
import { performanceMark, traceFocus, traceId } from "../../scene/performanceTrace";
import { automaticFocusPresentation } from "../automaticFocusPresentation";
import { directionalFocusTarget } from "../directionalFocus";
import type {
  FocusPresentation,
  NativeHostContextValue,
  NativePlacement,
  TVFocusPresence,
} from "../nativeHostContext";
import type { NativeRootOptions } from "../nativeRoot.types";
import { rokuColor } from "../styleSheet";
import type { FocusDirection, NativeOverrides } from "./nativeOverrides";
import { createFocusEngine } from "./focusEngine";
import { nestedMaskShifts, scrollAlignments } from "./scrollPlans";
import type { PreparedWrite } from "./focusTable";
import { createLabelPrefetch } from "./labelPrefetch";
import { layoutPresentedLabel, type PresentedLabel } from "../../layout/nativeNodeFields";
import { systemAllowsInput } from "./announcer";
import { changedTitle, hintStyleNotPresented, hintTitleNotPresented } from "./focusHints";

declare const __DEV__: boolean;
declare const __RNR_EXPERIMENT_DIRECT_COMMIT__: boolean;
declare const __RNR_PERF_TRACE__: boolean;

/** What a TVFocusGuideView tells directional navigation, read when a key arrives. */
export interface FocusGuide {
  /** Placement IDs focus entering the guide goes to, first enabled one wins. */
  destinations(): readonly string[];
  /** Entering focus returns to the descendant that last had it. */
  readonly autoFocus: boolean;
  /** Directions in which focus cannot leave the guide. */
  trapped(direction: FocusDirection): boolean;
  lastFocused(): string | undefined;
}

/** What a destination search read that a commit does not carry. */
interface Trace {
  /** The answer follows state that changes without a commit. */
  dynamic: boolean;
  /** A guide whose answer follows that state was asked, but may not matter. */
  volatile: boolean;
}

export interface FocusContext<Geometry extends CommittedGeometry> {
  readonly port: SceneGraphPort;
  readonly options: NativeRootOptions;
  readonly lifetime: RootLifetime;
  readonly committed: PlacementSource<Geometry>;
  readonly overrides: Pick<NativeOverrides, "empty" | "focusTarget">;
  readonly preparedSpatialFocus?: ReturnType<
    typeof import("../../direct/spatialFocus").preparedSpatialFocus
  >;
  readonly focusCandidates?: (
    guides: ReadonlyMap<string, FocusGuide>,
    enabled: (id: string) => boolean,
  ) => (readonly [string, NativePlacement])[];
  readonly recoveryCandidate?: (enabled: (id: string) => boolean) => string | undefined;
  readonly submitReturn?: (
    target: SceneTreeElement,
    writes: readonly FocusPresentationWrite[],
    hold: () => boolean,
  ) => boolean;
  readonly watchTitle?: (target: string | undefined) => void;
  readonly presentedLabel: (walk: Geometry, id: string) => PresentedLabel | undefined;
  readonly paint: { readonly settled: boolean };
  readonly root: () => NativeCommitRoot;
  readonly whenCommitted: () => Promise<void>;
}

/** How many controls the focus history remembers. */
const focusHistory = 32;
/** One frame for effects from the commit that lost focus to request it again. */
const recoveryGraceMs = 20;
/** How long focus rests on a control before it may leave a list past items that
 * are not mounted. A list hears of a move only once JavaScript, and an app that
 * scrolls it from a focus handler, have caught up with the render thread. */
const listCatchUpMs = 1000;
/** The same for a list that has yet to mount items it wants. They normally come
 * in a moment, but an app can keep them back, and focus must not stay for good. */
const listFillMs = 5000;

/** A virtualized list around a node, and the child of the list the node is in. */
interface MountedList {
  readonly list: SceneTreeElement;
  readonly item: SceneTreeElement;
  readonly space: CollectionSpace;
  /** The spacer before the mounted items. */
  readonly before: SceneTreeElement;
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
export function createFocusRequests<Geometry extends CommittedGeometry>(
  context: FocusContext<Geometry>,
) {
  const { port, options, lifetime, committed } = context;
  let request = 0;
  let admitted = 0;
  const allowed = systemAllowsInput.bind(undefined, options);
  /** Development only: the card a directional move went to, which has no title
   * to present, until a commit shows whether a Text changed with it. */
  let titleWatch: string | undefined;
  const deferred = new Set<() => void>();
  let waitingForMask: (() => void) | undefined;
  /** Set while a commit hands focus over: the placements it is about to publish. */
  let handingOver: ((id: string) => NativePlacement | undefined) | undefined;
  const guides = new Map<string, FocusGuide>();
  const enabled = (id: string) => options.input?.isTargetEnabled(id) === true;
  /** Placements that recently had focus, newest last, for focus recovery. */
  const recent: string[] = [];
  /** Recent placements that were hidden, disabled or covered since they last had focus. */
  const covered = new Set<string>();
  /** The control each covered screen or modal was opened from: Back returns focus there. */
  const openers = new Set<string>();
  let focusedAt = -Infinity;
  const remember = (id: string) => {
    covered.delete(id);
    openers.delete(id);
    if (recent[recent.length - 1] === id) return;
    focusedAt = performance.now();
    const index = recent.indexOf(id);
    if (index >= 0) recent.splice(index, 1);
    recent.push(id);
    if (recent.length > focusHistory) {
      // Forget unmounted controls first, then ones that stayed usable, then
      // the rest of covered screens, and their openers last, so Back returns
      // focus to an opener however long the viewer browsed above it.
      const older = recent.length - 1;
      const oldest = (test: (entry: string) => boolean) =>
        recent.findIndex((entry, at) => at < older && test(entry));
      let evict = oldest((entry) => !committed.placements.has(entry));
      if (evict < 0) evict = oldest((entry) => !covered.has(entry));
      if (evict < 0) evict = oldest((entry) => !openers.has(entry));
      const [forgotten] = recent.splice(Math.max(evict, 0), 1);
      covered.delete(forgotten!);
      openers.delete(forgotten!);
    }
  };
  /** A placed control that a focus request would be sent to now. */
  const usable = (id: string) => {
    if (options.input?.isTargetEnabled(id) !== true) return false;
    const placement = committed.placements.get(id);
    return (
      placement !== undefined &&
      placement.modalBlocked !== true &&
      placement.visible !== false &&
      placement.focusable !== false
    );
  };
  /**
   * Where focus goes when no usable control has it, as the tvOS and Android TV
   * focus engines decide: the control that most recently had focus and was
   * covered since, but can take focus again (the opener, after a screen or modal
   * above it closes), else the top-left control. A control that stayed usable
   * all along, such as a tab bar, is not an opener: a pushed screen keeps focus.
   */
  const recoveryTarget = (): string | undefined => {
    for (let index = recent.length - 1; index >= 0; index--)
      if (covered.has(recent[index]) && usable(recent[index])) return recent[index];
    RNR_DIRECT: if (context.recoveryCandidate) return context.recoveryCandidate(enabled);
    let best: string | undefined,
      top = Infinity,
      left = Infinity;
    for (const [id, placement] of committed.placements) {
      const { x, y } = placement.global;
      if ((y < top - 0.5 || (y <= top + 0.5 && x < left)) && usable(id)) {
        best = id;
        top = y;
        left = x;
      }
    }
    return best;
  };
  /**
   * True when the application's own tree left focus nowhere usable: nothing has
   * had focus yet, or the control that had it was unmounted, hidden or
   * disabled. Native focus moving elsewhere (Roku's keyboard dialog, a system
   * overlay) leaves the last control usable, so it is not a loss.
   */
  const focusLost = () => {
    const input = options.input;
    if (!input || lifetime.retired || input.focusRequestPending || deferred.size || !allowed())
      return false;
    const id = input.focusedID;
    if (id && usable(id)) {
      remember(id);
      return false;
    }
    const last = id ?? input.lastFocusedID ?? recent[recent.length - 1];
    return input.hasTargets && (last === undefined || !usable(last));
  };
  let recovery: { timer?: ReturnType<typeof setTimeout> } | undefined;
  const cancelRecovery = () => {
    clearTimeout(recovery?.timer);
    recovery = undefined;
  };
  /** After a commit, once the application's effects had their turn to ask for focus. */
  const scheduleRecovery = () => {
    if (recovery || !focusLost()) return;
    const attempt: { timer?: ReturnType<typeof setTimeout> } = {};
    recovery = attempt;
    const recover = () => {
      if (recovery !== attempt) return;
      clearTimeout(attempt.timer);
      recovery = undefined;
      if (!focusLost()) return;
      const target = recoveryTarget();
      if (target) requestNow(target, undefined, undefined, "imperative", true);
    };
    attempt.timer = setTimeout(recover, recoveryGraceMs);
    // When every commit has settled the effects have certainly run: no need to wait out the rest.
    void context.whenCommitted().then(
      () => {
        if (recovery !== attempt) return;
        clearTimeout(attempt.timer);
        attempt.timer = setTimeout(recover, 0);
      },
      () => {
        if (recovery === attempt) {
          clearTimeout(attempt.timer);
          recovery = undefined;
        }
      },
    );
  };
  /** Whether `id` is `ancestor` or placed inside it. */
  const within = (id: string, ancestor: string) => {
    const seen = new Set<string>();
    for (
      let at: string | undefined = id;
      at !== undefined && !seen.has(at);
      at = committed.placements.get(at)?.parentID
    ) {
      if (at === ancestor) return true;
      seen.add(at);
    }
    return false;
  };
  /** Guides containing `id`, innermost first. */
  const guidesOf = (id: string) => {
    const result: string[] = [];
    const seen = new Set<string>();
    for (
      let at: string | undefined = id;
      at !== undefined && !seen.has(at);
      at = committed.placements.get(at)?.parentID
    ) {
      if (guides.has(at)) result.push(at);
      seen.add(at);
    }
    return result;
  };
  /** Where focus entering guide `guide` from `origin` lands: a destination, the
   * descendant that last had focus, or the nearest focusable descendant. An
   * answer that comes from the descendant that last had focus is dynamic: it
   * changes with every focus move, with no commit between. */
  const entry = (guide: string, origin: string, direction: FocusDirection, trace: Trace) => {
    const state = guides.get(guide)!;
    const destination = state
      .destinations()
      .find((candidate) => candidate !== origin && enabled(candidate));
    if (destination) return destination;
    const last = state.autoFocus ? state.lastFocused() : undefined;
    if (state.autoFocus) trace.dynamic = true;
    if (last && last !== origin && enabled(last) && within(last, guide)) return last;
    const placement = committed.placements.get(origin);
    return placement
      ? directionalFocusTarget(
          placement.global,
          direction,
          committed.placements,
          (candidate) => candidate !== origin && enabled(candidate) && within(candidate, guide),
        )
      : undefined;
  };
  /** A guide whose own region takes a spatial move: one with somewhere to send it.
   * With `assume`, a guide whose answer depends on the descendant that last had
   * focus (and has no destination) answers as if it always, or never, did. */
  const catches = (id: string, trace: Trace, assume?: boolean) => {
    const guide = guides.get(id);
    if (!guide) return false;
    if (guide.destinations().some(enabled)) return true;
    if (!guide.autoFocus) return false;
    trace.volatile = true;
    if (assume !== undefined) return assume;
    const last = guide.lastFocused();
    return last !== undefined && enabled(last);
  };
  /** Applies TVFocusGuideView rules to a spatial move from `id` that found `target`. */
  const guided = (
    id: string,
    direction: FocusDirection,
    target: string | undefined,
    trace: Trace,
  ) => {
    if (!guides.size) return target;
    // Focus entering a guide from outside goes where the guide says; the
    // outermost guide entered decides.
    if (target !== undefined) {
      const entered = guidesOf(target).filter((guide) => !within(id, guide));
      const outermost = entered.at(-1);
      if (outermost !== undefined) target = entry(outermost, id, direction, trace);
    }
    // A trapped direction keeps focus inside the guide.
    for (const guide of guidesOf(id))
      if (guides.get(guide)!.trapped(direction) && (target === undefined || !within(target, guide)))
        return id;
    return target;
  };

  /** The virtualized lists around each node, innermost first, kept between commits. */
  let listsAround = new WeakMap<SceneTreeElement, readonly MountedList[]>();
  /** Where the nearest control or guide that `list` has in a direction sends
   * focus, unless it is further away than one length of the list. */
  const nearestInList = (
    from: LayoutRect,
    id: string,
    direction: FocusDirection,
    pool: Iterable<readonly [string, NativePlacement]>,
    { list, space }: MountedList,
    trace: Trace,
  ): { id: string | undefined; item: SceneTreeElement } | undefined => {
    const itemOf = (candidate: string) => {
      let at = committed.placements.get(candidate)?.node;
      while (at && at.parent !== list) at = at.parent;
      return at;
    };
    const nearest = directionalFocusTarget(
      from,
      direction,
      pool,
      (candidate) =>
        candidate !== id &&
        (enabled(candidate) || (catches(candidate, trace) && !within(id, candidate))) &&
        itemOf(candidate) !== undefined,
    );
    const item = nearest === undefined ? undefined : itemOf(nearest);
    if (nearest === undefined || !item) return undefined;
    const to = committed.placements.get(nearest)!.global;
    const gap = space.horizontal
      ? Math.max(to.x - from.x - from.width, from.x - to.x - to.width)
      : Math.max(to.y - from.y - from.height, from.y - to.y - to.height);
    if (gap > space.viewport) return undefined;
    return { id: guides.size ? guided(id, direction, nearest, trace) : nearest, item };
  };
  /**
   * Holds a move along a virtualized list in that list for as long as the list
   * goes on in its direction, as the tvOS and Android lists do. The nearest
   * control can be outside: the next item is scrolled out while a menu is
   * beside it, or is not mounted yet.
   */
  const alongLists = (
    origin: SceneTreeElement,
    from: LayoutRect,
    id: string,
    direction: FocusDirection,
    pool: Iterable<readonly [string, NativePlacement]>,
    target: string | undefined,
    dynamic: boolean,
  ): { handled: boolean; target?: string; dynamic: boolean } => {
    // Controls share most of their ancestors, so each remembers its own answer.
    const unknown: SceneTreeElement[] = [];
    let known: readonly MountedList[] | undefined;
    for (let at: SceneTreeElement | undefined = origin; at; at = at.parent) {
      known = listsAround.get(at);
      if (known) break;
      unknown.push(at);
    }
    let lists: readonly MountedList[] = known ?? [];
    for (let depth = unknown.length - 1; depth >= 0; depth--) {
      const item = unknown[depth];
      const list: SceneTreeElement | undefined = item.parent;
      const children = list?.children;
      for (let index = 0; children && index < children.length && index < 8; index++) {
        const child = children[index];
        const space =
          child.kind === "element" &&
          (child.props.layout?.style?.[collectionSpace as never] as CollectionSpace | undefined);
        if (!space) continue;
        lists = [{ list: list!, item, space, before: child }, ...lists];
        break;
      }
      listsAround.set(item, lists);
    }
    const horizontal = direction === "left" || direction === "right";
    const forward = direction === "right" || direction === "down";
    for (let index = 0; index < lists.length; index++) {
      const { item, space, before }: MountedList = lists[index];
      const list: SceneTreeElement = lists[index].list;
      if (space.horizontal !== horizontal) continue;
      let found: SceneTreeElement | undefined =
        target === undefined ? undefined : committed.placements.get(target)?.node;
      while (found && found.parent !== list) found = found.parent;
      if (found && !space.before && !space.after) break;
      const children: SceneTreeElement["children"] = list.children;
      const start = children.indexOf(before);
      let end = start + 1;
      while (end < children.length) {
        const child = children[end];
        if (child.kind === "element" && child.props.layout?.style?.[collectionSpace as never])
          break;
        end++;
      }
      const at = children.indexOf(item);
      const next = forward ? at + 1 : at - 1;
      if (!found && children[next] !== undefined && next !== (forward ? end : start)) {
        const trace: Trace = { dynamic: false, volatile: false };
        const inside = nearestInList(from, id, direction, pool, lists[index], trace);
        if (inside) {
          // What a guide says can change between commits, so it is asked again.
          if (trace.dynamic || trace.volatile) dynamic = true;
          if (inside.id === id) return { handled: true, dynamic };
          target = inside.id;
          found = inside.item;
        }
      }
      // Items that are not mounted lie between the control and the target.
      const to = found ? children.indexOf(found) : forward ? Infinity : -1;
      const low = Math.min(at, to),
        high = Math.max(at, to);
      const skipped =
        (low < start && start < high && space.before) || (low < end && end < high && space.after);
      if (skipped) {
        if (performance.now() - focusedAt < (skipped === "filling" ? listFillMs : listCatchUpMs))
          return { handled: true, dynamic: true };
        dynamic = true;
      }
      if (found) break;
    }
    return target === undefined ? { handled: false, dynamic } : { handled: true, target, dynamic };
  };
  /** The card a directional key would move focus to, and whether the key is
   * handled at all. It requests nothing. `dynamic` is true when the answer reads
   * state that changes without a commit (the descendant a guide returns to), so
   * it cannot be prepared ahead of the key. */
  const destinationDetail = (
    id: string,
    direction: FocusDirection,
    /** The placements that can be candidates, in committed order; all of them by default. */
    pool: Iterable<readonly [string, NativePlacement]> = committed.placements,
  ): { handled: boolean; target?: string; dynamic: boolean } => {
    const trace: Trace = { dynamic: false, volatile: false };
    const placement = committed.placements.get(id);
    const override = context.overrides.focusTarget(id, direction);
    const tag = override ? override.tag : placement?.focusTargets?.[direction];
    if (tag === null) return { handled: true, dynamic: false };
    if (tag === undefined) {
      if (!placement) return { handled: false, dynamic: false };
      RNR_DIRECT: if (context.focusCandidates && pool === committed.placements)
        pool = candidates ??= context.focusCandidates(guides, enabled);
      RNR_DIRECT: if (
        (typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ === "undefined" ||
          __RNR_EXPERIMENT_DIRECT_COMMIT__) &&
        context.preparedSpatialFocus &&
        Array.isArray(pool) &&
        !guides.size
      ) {
        const target = context.preparedSpatialFocus(pool, placement.global, direction);
        return placement.node
          ? alongLists(placement.node, placement.global, id, direction, pool, target, false)
          : { handled: target !== undefined, target, dynamic: false };
      }
      // The table's candidate pool already selected the enabled controls.
      // Guides can also enter that pool without an enabled input target.
      const preselected = pool === candidates;
      // An empty guide region can catch a move too, when it has somewhere to send it.
      const search = (assume?: boolean) => {
        const seen: Trace = assume === undefined ? trace : { dynamic: false, volatile: false };
        return guided(
          id,
          direction,
          directionalFocusTarget(
            placement.global,
            direction,
            pool,
            (candidate) =>
              candidate !== id &&
              ((preselected && !guides.has(candidate)) ||
                enabled(candidate) ||
                (catches(candidate, seen, assume) && !within(id, candidate))),
          ),
          seen,
        );
      };
      const target = search();
      // A guide that returns focus to the descendant that last had it catches a
      // move or not as focus moves. The answer is still prepared when it comes
      // out the same whether each such guide catches or not.
      if (trace.volatile && (search(true) !== target || search(false) !== target))
        trace.dynamic = true;
      if (target === id) return { handled: true, dynamic: trace.dynamic };
      if (placement.node)
        return alongLists(
          placement.node,
          placement.global,
          id,
          direction,
          pool,
          target,
          trace.dynamic,
        );
      return target
        ? { handled: true, target, dynamic: trace.dynamic }
        : { handled: false, dynamic: trace.dynamic };
    }
    const target = committed.placedTags.get(tag);
    if (!target || !options.input?.isTargetEnabled(target))
      return { handled: false, dynamic: false };
    return { handled: true, target: target !== id ? target : undefined, dynamic: false };
  };
  const destination = (
    id: string,
    direction: FocusDirection,
  ): { handled: boolean; target?: string } => destinationDetail(id, direction);
  const prefetch = createLabelPrefetch({
    options,
    committed,
    presentedLabel: context.presentedLabel,
    lifetime,
    overrides: context.overrides,
    paint: context.paint,
    root: context.root,
    allowed,
    destination: (id, direction) => destination(id, direction).target,
  });

  /** The placements a directional search can choose from: the controls and the
   * guides, which are a few hundred of a screen's thousand placements. Held
   * between commits for the table, which asks for dozens of searches. */
  let candidates: (readonly [string, NativePlacement])[] | undefined;
  /** What the guides decide, as a render of their props may change it with no
   * placement moving. */
  const guideKey = () => {
    let key = "";
    for (const [id, guide] of guides) {
      const traps = (["up", "down", "left", "right"] as const).map((direction) =>
        guide.trapped(direction),
      );
      key += `${id}:${guide.destinations().join(",")}:${guide.autoFocus}:${traps.join(",")}\n`;
    }
    return key;
  };
  /** Nodes given an id for the router's writes: a card's background has none. */
  const named = new WeakSet<SceneNodeRef>();
  /** Masks are shared by every card in their layer, so their names are their own. */
  const maskNames = new WeakMap<SceneNodeRef, string>();
  let maskSequence = 0;
  const maskRouterId = (node: SceneTreeElement): string | undefined => {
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
  const routerId = (node: SceneTreeElement, fallback: string): string | undefined => {
    const own = node.props.fields?.id;
    if (typeof own === "string") return own;
    const ref = node.handle.nativeRef;
    if (!ref) return undefined;
    if (!named.has(ref)) {
      port.batch(() => port.set(ref, "id", fallback));
      named.add(ref);
    }
    return fallback;
  };
  /**
   * What the router writes as focus moves onto or off a card: the same colors,
   * opacity, scale and title a directional key presents early, and the Views
   * its presence names, here absolute values because the router does not know
   * the state a card is leaving. A card whose move cannot be presented gets no
   * writes and React's commit paints it. Titles are written only for the cards
   * a key from the focused one reaches, whose layouts idle prefetching warms.
   */
  const tableWrites = (id: string, detail: "full" | "plain") => {
    const walk = committed.walk;
    const node = committed.placements.get(id)?.node;
    if (!node || !walk?.retained || !context.paint.settled || !context.overrides.empty)
      return undefined;
    const presence = presenceOf(node);
    const presentation = presentationOf(node);
    // Where each planned scroll layer around the card goes once it has focus.
    const alignments = scrollAlignments(walk, node);
    if (!presentation && !presence.length && !alignments.length) return undefined;
    const prepared = (writes: readonly FocusPresentationWrite[]) =>
      writes.flatMap(({ node: target, fields }): PreparedWrite[] => {
        const name = routerId(target, `${id}#paint`);
        return name ? [{ node: name, fields: fields as PreparedWrite["fields"] }] : [];
      });
    try {
      const side = (gaining: boolean) => [
        ...(presentation ? (cardWrites(walk, node, presentation, gaining, false) ?? []) : []),
        ...(presenceWrites(committed, walk, presence, gaining, false) ?? []),
      ];
      const gain = side(true);
      const label = presentation?.label;
      const plan =
        detail === "full" && label ? context.presentedLabel(walk, label.nativeID) : undefined;
      if (plan && label) {
        const planned = layoutPresentedLabel(plan, label.text);
        gain.push({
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
      const lose = side(false);
      const scrolled = alignments.flatMap(
        ({ layer, translation, scrollRange }): PreparedWrite[] => {
          const name = routerId(layer, `${id}#scroll`);
          if (!name) return [];
          return [
            scrollRange
              ? { node: name, fields: {}, scrollRange }
              : { node: name, fields: { translation } },
          ];
        },
      );
      // Masks nested under a mask outside a moving layer are placed from that
      // mask's origin, so they move with the layer only if written too.
      for (const { mask, maskOffset } of nestedMaskShifts(walk, alignments)) {
        const maskName = maskRouterId(mask);
        if (maskName) scrolled.push({ node: maskName, fields: { maskOffset } });
      }
      const preparedGain = [...prepared(gain), ...scrolled];
      return {
        ...(preparedGain.length ? { gain: preparedGain } : {}),
        ...(lose.length ? { lose: prepared(lose) } : {}),
      };
    } catch {
      // A transform the commit would report is left to the commit.
      return undefined;
    }
  };
  /** Counts the commits that moved, hid, linked or modally covered a control. */
  let placementRevision = 0;
  const engine = options.input
    ? createFocusEngine({
        port,
        input: options.input,
        lifetime,
        source: {
          destination: (id, direction) =>
            destinationDetail(
              id,
              direction,
              (candidates ??= [...committed.placements].filter(
                ([candidate]) => enabled(candidate) || guides.has(candidate),
              )),
            ),
          usable,
          writes: tableWrites,
          refresh: () => {
            candidates = undefined;
            listsAround = new WeakMap();
            RNR_DIRECT: if (context.focusCandidates)
              candidates = context.focusCandidates(guides, enabled);
          },
          stamp: () => `${placementRevision}|${guideKey()}|${options.input!.enabledTargetsKey()}`,
        },
        ready: () => allowed() && context.paint.settled,
      })
    : undefined;

  /**
   * `fromCommitted` marks a request the engine makes from the committed layout
   * (a directional move or recovery). Its native target is already on screen,
   * so unrelated raster work need not hold the remote. An application request
   * can refer to a render whose native controls have not been published yet.
   */
  const requestNow = (
    id: string,
    view: Parameters<NativeHostContextValue["requestFocus"]>[1],
    isCurrent: Parameters<NativeHostContextValue["requestFocus"]>[2],
    origin: Parameters<NativeHostContextValue["requestFocus"]>[3],
    fromCommitted = false,
  ) => {
    if (lifetime.retired || !allowed()) return;
    prefetch.cancel();
    // JavaScript's own request wins over anything the render thread would move
    // to from its prepared table: stop the router following it. A directional
    // request does not need this, because the router already waits for the
    // keys it sent here.
    if (origin !== "directional" && id !== options.input?.focusedID) engine?.invalidate();
    const generation = ++request;
    let maskPending = false;
    RNR_DIRECT: waitingForMask = undefined;
    const eligible = () => {
      if (view) id = view.nativeID;
      const placement = (handingOver ? handingOver(id) : undefined) ?? committed.placements.get(id);
      RNR_DIRECT: maskPending = false;
      if (
        !lifetime.retired &&
        generation >= admitted &&
        (fromCommitted || handingOver || context.paint.settled) &&
        allowed() &&
        isCurrent?.() !== false &&
        (!view || placement?.view === view) &&
        placement?.modalBlocked !== true &&
        placement?.visible !== false &&
        placement?.focusable !== false
      ) {
        RNR_DIRECT: if (placement?.maskPending) {
          maskPending = true;
          return;
        }
        return placement?.handle.nativeRef;
      }
    };
    // A directional move that must wait for the commit in progress holds later
    // directions; they would otherwise resolve from the same stale focus and
    // collapse into this move. Released once, when it is sent or dropped.
    let releaseDirections: (() => void) | undefined;
    // The directions queued before this request waited belong to the screen it
    // leaves; those queued while it waited are for the one it lands on.
    let queuedBefore = 0;
    const unholdDirections = () => {
      const release = releaseDirections;
      releaseDirections = undefined;
      release?.();
    };
    const submit = () => {
      const ref = eligible();
      if (!ref) return;
      deferred.delete(submit);
      // Refused attempts cannot cancel a held press or supersede an admitted
      // request. Fence input only when a native command can actually be sent.
      admitted = generation;
      const keepQueued = releaseDirections
        ? Math.max(0, (options.input?.queuedDirectionCount ?? 0) - queuedBefore)
        : 0;
      options.input?.requestFocus(
        id,
        origin,
        (from, confirm) => {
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
        },
        keepQueued,
      );
      // The sent request fences input from here on.
      unholdDirections();
      // Input cancellation callbacks may retire this root or request focus again.
      if (generation !== admitted || eligible() !== ref) return;
      if (typeof __DEV__ !== "undefined" && __DEV__)
        titleWatch =
          origin === "directional" &&
          !committed.placements.get(id)?.node?.props.layout?.focusPresentation?.label
            ? id
            : undefined;
      RNR_DIRECT: if (typeof __DEV__ !== "undefined" && __DEV__) context.watchTitle?.(titleWatch);
      RNR_DIRECT: if (
        origin !== "directional" &&
        covered.has(id) &&
        context.submitReturn &&
        context.overrides.empty
      ) {
        const plan = returnPaint(committed, id, handingOver);
        if (
          plan &&
          context.submitReturn(
            plan.target,
            plan.writes,
            () => options.input?.focusRequestPending === true,
          )
        )
          return;
      }
      // Only a device observation may acknowledge focus ownership.
      if (origin !== "directional" || !submitDirectionalPresentation(context, id))
        port.batch(() => {
          RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
            traceFocus("issued", id, "js");
          port.set(ref, "gainFocus", true);
        });
    };
    if (eligible()) submit();
    else {
      // Layout effects can still see the previous native eligibility. Recheck
      // after attachment, modal dismissal and asynchronous text preparation.
      // Directions pressed meanwhile wait for the request too, as for a sent one.
      releaseDirections = options.input?.holdDirections(origin);
      queuedBefore = options.input?.queuedDirectionCount ?? 0;
      deferred.add(submit);
      void context.whenCommitted().then(
        () => {
          if (deferred.delete(submit)) {
            submit();
            RNR_DIRECT: if (maskPending && generation === request) {
              // A React commit can settle before a mask decodes. Keep only the
              // last request, without holding directional input until decode.
              const retry = () => {
                submit();
                if (
                  waitingForMask === retry &&
                  (admitted === generation ||
                    (!maskPending && !handingOver && context.paint.settled))
                )
                  waitingForMask = undefined;
              };
              waitingForMask = retry;
              RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
                performanceMark("focus-deferred", `id=${traceId(id)} count=1`);
            }
          }
          // Sent above, or waiting for presentation: later directions may proceed.
          unholdDirections();
        },
        () => {
          deferred.delete(submit);
          unholdDirections();
        },
      );
    }
  };

  const requestFocus: NativeHostContextValue["requestFocus"] = (id, view, isCurrent, origin) =>
    requestNow(id, view, isCurrent, origin);

  return {
    requestFocus,
    /** Register a TVFocusGuideView's rules for directional moves. */
    registerFocusGuide(id: string, guide: FocusGuide): () => void {
      guides.set(id, guide);
      RNR_DIRECT: if (context.focusCandidates) candidates = undefined;
      engine?.topologyChanged();
      return () => {
        if (guides.get(id) === guide) {
          guides.delete(id);
          RNR_DIRECT: if (context.focusCandidates) candidates = undefined;
          engine?.topologyChanged();
        }
      };
    },
    /** The root is unmounting: stop the router following this root's table. */
    retire() {
      engine?.retire();
    },
    /** A commit changed what a directional search reads of a placement. */
    placementsChanged() {
      placementRevision++;
      listsAround = new WeakMap();
      RNR_DIRECT: if (context.focusCandidates) candidates = undefined;
    },
    /** A render changed no node, but what the table answers can still be different (a guide's destinations). */
    renderSettled(repairPaint = true) {
      engine?.commit(repairPaint);
    },
    /** A guide's destinations or a node's focus links changed outside a commit. */
    topologyChanged() {
      RNR_DIRECT: if (context.focusCandidates) candidates = undefined;
      engine?.topologyChanged();
    },
    /** Supersede every pending request, for input cancellation or suspension. */
    fence() {
      engine?.invalidate();
      prefetch.cancel();
      cancelRecovery();
      admitted = ++request;
      deferred.clear();
      RNR_DIRECT: waitingForMask = undefined;
    },
    /**
     * A commit is being written, and its placements are not published yet: send the requests
     * that wait for a control it places now, in its native batch and before it removes the
     * control that has focus, so focus is never between the two. The same request goes out
     * as would after the publication; only its turn is earlier.
     */
    handover(plan: FocusHandover) {
      if (lifetime.retired || (!deferred.size && !waitingForMask)) return;
      handingOver = (id) =>
        plan.removedIds.has(id)
          ? undefined
          : (plan.placements.get(id) ?? (plan.local ? committed.placements.get(id) : undefined));
      try {
        // The newest request wins, as the device would decide when it got them all at once; the
        // ones before it are then superseded and send nothing. A newest one that cannot be
        // sent leaves the one before it to.
        for (const submit of [...deferred].reverse()) submit();
        RNR_DIRECT: waitingForMask?.();
      } finally {
        handingOver = undefined;
      }
    },
    /** Retry waiting requests after a commit was published. A modal can lose
     * native focus as soon as its tree detaches, so the return target must not
     * wait for the application's layout callbacks. */
    retryDeferred(mayRegisterTargets?: boolean) {
      listsAround = new WeakMap();
      RNR_DIRECT: if (!engine && context.focusCandidates) candidates = undefined;
      // The newest control a commit covers is the one its screen or modal was
      // opened from.
      let opener: string | undefined;
      for (const id of recent)
        if (!usable(id) && !covered.has(id)) {
          covered.add(id);
          opener = id;
        }
      if (opener) openers.add(opener);
      for (const submit of [...deferred]) submit();
      RNR_DIRECT: waitingForMask?.();
      prefetch.schedule();
      // Scheduler-owned commits issue before React runs target registration
      // effects. Check once after those effects when this publication could
      // have placed the first controls on the screen.
      if (mayRegisterTargets && options.input && !options.input.hasTargets)
        queueMicrotask(scheduleRecovery);
      else scheduleRecovery();
      engine?.commit();
    },
    /** The device reported a focus change: remember the control for recovery. */
    focusObserved() {
      const id = options.input?.focusedID;
      if (id) remember(id);
      prefetch.schedule();
      engine?.settled();
    },
    /** Input stopped waiting: the keys it held were handled or its request ended. */
    inputSettled() {
      engine?.settled();
    },
    /** Development only: a commit is about to be published. When the device has
     * confirmed a move to a card without a title presentation and this commit
     * changed a Text, say that the title could be drawn early. */
    noteCommit(
      planned: ReadonlyMap<SceneTreeElement, SceneFields> | undefined,
      before: ReadonlyMap<SceneTreeElement, SceneFields> | undefined,
    ) {
      if (typeof __DEV__ !== "undefined" && __DEV__) {
        const target = titleWatch;
        if (!target || !planned || options.input?.focusedID !== target) return;
        titleWatch = undefined;
        const title = changedTitle(planned, before);
        if (title !== undefined) hintTitleNotPresented(title, target);
      }
    },
    /** Stop laying out neighbour titles: a key, commit or unmount came. */
    cancelPrefetch: prefetch.cancel,
    /** Lay out neighbour titles in idle time once focus has settled. */
    schedulePrefetch: prefetch.schedule,
    /** Move focus in a direction from the input's navigation target. */
    navigate(direction: FocusDirection): boolean {
      const id = options.input?.navigationFocusID;
      if (!id || !options.input?.isTargetEnabled(id)) {
        // A focus request the app made is still on its way. NativeInput queues
        // keys while it waits for the device; a key that arrives before the
        // commit sends the request is dropped.
        if (options.input?.focusRequestPending || deferred.size) return true;
        // No usable control has focus: a direction key gives it to one, as on
        // tvOS and Android TV.
        const target = recoveryTarget();
        if (!target) return false;
        requestNow(target, undefined, undefined, "imperative", true);
        return true;
      }
      remember(id);
      RNR_DIRECT: if (context.focusCandidates) candidates = undefined;
      const { handled, target } = destination(id, direction);
      if (target) requestNow(target, undefined, undefined, "directional", usable(target));
      return handled;
    },
  };
}

/** Draw a covered opener at its requested appearance when a native transfer
 * brings it back. Its old handle and every named presence must still denote the
 * same physical controls. A newer observation or a rejected request reconciles
 * the preview through the same field writer as a directional move. */
function returnPaint(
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
      presence.some((p) => pending(p.nativeID)?.node !== committed.placements.get(p.nativeID)?.node)
    )
      return;
    const presentation = presentationOf(target);
    const gain = presentation ? cardWrites(walk, target, presentation, true) : [];
    const visible = presenceWrites(committed, walk, presence, true, true);
    if (gain && visible && (gain.length || visible.length))
      return { target, writes: gain.concat(visible) };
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
function submitDirectionalPresentation<Geometry extends CommittedGeometry>(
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
  // in background color, opacity and scale is asked for both states, once per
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
    const left = presenceWrites(committed, walk, fromPresence, false, true);
    const arrived = left && presenceWrites(committed, walk, toPresence, true, true);
    if (!arrived) return undefined;
    writes.push(...left, ...arrived);
  } catch {
    // A transform the commit would report is left to the commit.
    return undefined;
  }
  if (!writes.length && !to?.label) return undefined;
  if (to?.label) {
    const plan = context.presentedLabel(walk, to.label.nativeID);
    if (!plan) return undefined;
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
  return writes;
}

/**
 * The writes that move one card to its focused (`gaining`) or resting look, or
 * undefined when the card cannot be presented: a field the presentation changes
 * is not committed in the state the card is leaving, so the commit would not
 * agree with the write. The values come from the same functions the commit
 * uses to turn a style into native fields. A write that is not `strict` is
 * absolute, for a router that does not know the state the card is leaving.
 */
function cardWrites(
  walk: CommittedGeometry,
  node: SceneTreeElement,
  presentation: FocusPresentation,
  gaining: boolean,
  strict = true,
): FocusPresentationWrite[] | undefined {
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
    writes.push({
      node: paint,
      fields: { color: rokuColor(gaining ? presentation.focusedColor : presentation.restingColor) },
    });
  }
  if (leaving && arriving) {
    const committed = walk.fields.get(node);
    if (!committed) return undefined;
    const fields: Record<string, number | readonly number[]> = {};
    if (leaving.opacity !== undefined && arriving.opacity !== undefined) {
      if (strict && !Object.is(committed.opacity, leaving.opacity)) return undefined;
      fields.opacity = arriving.opacity;
    }
    if (leaving.transform && arriving.transform) {
      const rect = walk.rectangles.get(node);
      if (!rect) return undefined;
      const before = styleTransformFields(leaving, rect);
      const after = styleTransformFields(arriving, rect);
      if (!before || !after) return undefined;
      for (const field of ["scale", "rotation", "scaleRotateCenter"] as const) {
        if (strict && !sameFieldValue(committed[field], before[field])) return undefined;
        fields[field] = after[field] as number | readonly number[];
      }
    }
    if (Object.keys(fields).length) writes.push({ node, fields });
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
  strict: boolean,
): FocusPresentationWrite[] | undefined {
  const writes: FocusPresentationWrite[] = [];
  for (const presence of presences) {
    const node = committed.placements.get(presence.nativeID)?.node;
    if (!node) {
      if (strict) return undefined;
      continue;
    }
    const fields: { opacity?: number; visible?: boolean } = {};
    if (presence.opacity) {
      const { focused, resting } = presence.opacity;
      if (strict && !Object.is(walk.fields.get(node)?.opacity, gaining ? resting : focused))
        return undefined;
      fields.opacity = gaining ? focused : resting;
    }
    if (presence.visible)
      fields.visible = gaining ? presence.visible.focused : presence.visible.resting;
    if (Object.keys(fields).length) writes.push({ node, fields });
  }
  return writes;
}

/** The Views whose presence follows this Pressable's focus. */
function presenceOf(node: SceneTreeElement): readonly TVFocusPresence[] {
  const given = node.props.layout?.focusPresentation?.presence;
  if (given === undefined) return [];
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
  const derived = automaticFocusPresentation(layout?.view);
  return derived && given?.label ? { ...derived, label: given.label } : derived;
}
