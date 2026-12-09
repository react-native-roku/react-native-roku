import { withLabelShadows } from "../renderer/labelShadows";
declare const __RNR_PERF_TRACE__: boolean;
import { createElement, type ReactNode } from "react";
import { AudioResources, AudioResourceView } from "../media/imperativeAudio";
import { startupMark } from "../scene/performanceTrace";
import { FlexLayoutTree } from "../layout/flexLayout";
import { PreparedFieldCache } from "../layout/preparedFields";
import {
  createPreparedSceneRoot,
  reuseKeptSubtrees,
  reuseSceneGeometry,
  type SceneStructure,
  type SceneTreeElement,
} from "../renderer/SceneRoot";
import type { NativeCommitRoot } from "../direct/engine.types";
import { forgetAppliedFields, tryUpdateCommittedOpacity } from "../renderer/fieldWriter";
import { RokuHostError, type SceneFields, type SceneGraphPort } from "../scene/sceneGraph.types";
import {
  NativeHostContext,
  type NativeHostContextValue,
  type NativePlacement,
} from "./nativeHostContext";
import { bindNativeEnvironment } from "./environment";
import { findNodeHandle } from "./nativeViewHandle";
import type { NativeRootOptions } from "./nativeRoot.types";
import { dispatchNativeFocus } from "./focusEvents";
import { createImageProbe, registerImageProbe } from "./imageProbe";
import { RetryableCleanup } from "./root/disposal";
import { applyRetainedWalk, planFields, type FieldPlan } from "./root/fieldWalk";
import { KeptSubtreeMismatch } from "./root/keptSubtree";
import { createFocusRequests } from "./root/focusRequests";
import { subscribeSpatialFocus } from "./root/spatialActive";
import { labFocusReporter } from "./root/labFocus";
import { LayoutPass } from "./root/layoutPass";
import { NativeOverrides } from "./root/nativeOverrides";
import type { CommittedPlacements, RootLifetime } from "./root/placementWalk";
import { Announcer, PublicationQueue, systemAllowsInput } from "./root/publication";
import { contentExtent } from "./root/scrollPlans";
import { presentScrollLayers } from "./root/scrollPresentation";
import { RasterLeases } from "./root/textRasters";
import { createPresentedLabel } from "./root/presentedLabel";
export type { NativeRootOptions } from "./nativeRoot.types";

const mediaCommandFields = {
  video: "C30_VIDEO",
  audio: "C31_AUDIO",
} as const;

declare const __DEV__: boolean;

/** Whether a directional search reads the same of both placements. */
function sameForNavigation(a: NativePlacement | undefined, b: NativePlacement): boolean {
  if (!a) return false;
  if (a === b) return true;
  const [x, y] = [a.global, b.global];
  return (
    x.x === y.x &&
    x.y === y.y &&
    x.width === y.width &&
    x.height === y.height &&
    a.visible === b.visible &&
    a.focusable === b.focusable &&
    a.modalBlocked === b.modalBlocked &&
    a.parentID === b.parentID &&
    a.view === b.view &&
    (a.focusTargets === b.focusTargets ||
      (a.focusTargets?.up === b.focusTargets?.up &&
        a.focusTargets?.down === b.focusTargets?.down &&
        a.focusTargets?.left === b.focusTargets?.left &&
        a.focusTargets?.right === b.focusTargets?.right))
  );
}

declare const __RNR_NATIVE_TEXT__: boolean;

export function createNativeRoot(
  port: SceneGraphPort,
  options: NativeRootOptions,
): NativeCommitRoot {
  const lifetime: RootLifetime = { retired: false, publication: 0 };
  const committed: CommittedPlacements = {
    placements: new Map(),
    placedTags: new Map(),
    deliveredLayouts: new Map(),
  };
  const reportLabFocus = options.labFocus
    ? labFocusReporter(
        options.labFocus,
        () => committed.placements,
        () => options.input?.focusedID ?? null,
      )
    : undefined;
  const preparedFields = new PreparedFieldCache();
  // One persistent Yoga node per host element; Yoga reuses its own cached
  // results for everything a commit leaves unchanged.
  const layoutTree = new FlexLayoutTree();
  const overrides = new NativeOverrides();
  const rasters = new RasterLeases();
  const inlineLines = new WeakMap<SceneTreeElement, readonly SceneFields[]>();
  const announcer = new Announcer(
    options,
    committed,
    () => !lifetime.retired && systemAllowsInput(options),
  );
  const publications = new PublicationQueue(options, committed, announcer);
  const plans = new WeakMap<readonly SceneTreeElement[], FieldPlan>();
  const layoutContext = { options, committed, overrides, preparedFields, layoutTree, sceneKey: {} };
  const fieldContext = { options, committed, overrides, preparedFields, inlineLines };
  const whenNativeCommitted = () => publications.whenCommitted(root);
  const focus = createFocusRequests({
    port,
    options,
    lifetime,
    committed,
    overrides,
    paint: rasters,
    presentedLabel: createPresentedLabel({ options, committed, preparedFields, layoutTree }),
    root: () => root,
    whenCommitted: whenNativeCommitted,
  });

  const mediaCommand = (
    kind: "video" | "audio",
    id: string,
    fields: Readonly<Record<string, string | number | boolean>>,
  ) => {
    const code = mediaCommandFields[kind];
    const ref = committed.placements.get(id)?.handle.nativeRef;
    if (lifetime.retired || !ref || ref.type !== kind)
      throw new RokuHostError(`${code}_RETIRED`, `The ${kind} surface is not mounted`);
    for (const [field, value] of Object.entries(fields)) {
      if (
        field === "control" &&
        ["play", "prebuffer", "pause", "resume", "stop"].includes(String(value))
      )
        continue;
      if (
        (field === "seek" || (kind === "audio" && field === "pausedSeek")) &&
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0
      )
        continue;
      if (field === "mute" && typeof value === "boolean") continue;
      if (kind === "audio" && field === "autoplayAfterSeek" && typeof value === "boolean") continue;
      throw new RokuHostError(`${code}_COMMAND`, `Unsupported ${kind} command ${field}`);
    }
    port.batch(() => {
      for (const [field, value] of Object.entries(fields)) {
        // A paused seek goes to the port's native Audio component when it has
        // one, which holds the seek until Pause takes effect.
        if (field === "pausedSeek" && typeof value === "number") {
          if (port.setPausedAudioSeek) port.setPausedAudioSeek(ref, value);
          else port.set(ref, "seek", value);
        } else port.set(ref, field, value);
      }
    });
  };

  // The render thread can translate a layer and move its nested masks in the same batch.
  function scrollFields(ids: readonly string[]) {
    const fields: [SceneTreeElement, "translation" | "maskOffset"][] = [];
    const visit = (node: SceneTreeElement) => {
      for (const child of node.children)
        if (child.kind === "element") {
          if (child.type === "maskGroup") fields.push([child, "maskOffset"]);
          visit(child);
        }
    };
    for (const id of ids) {
      const layer = committed.placements.get(id)?.node;
      if (layer) {
        fields.push([layer, "translation"]);
        visit(layer);
      }
    }
    return fields;
  }

  const host: NativeHostContextValue = {
    get active() {
      return !lifetime.retired;
    },
    input: options.input,
    startSpinner: port.startSpinner
      ? (view, durationSeconds) => {
          const tag = findNodeHandle(view);
          const id = tag == null ? undefined : committed.placedTags.get(tag);
          if (!id) return;
          const placement = committed.placements.get(id);
          if (placement?.view !== view) return;
          const target = placement?.handle.nativeRef;
          if (target)
            return port.startSpinner?.(target, id, durationSeconds, [
              placement.local.width / 2,
              placement.local.height / 2,
            ]);
        }
      : undefined,
    viewInput: options.viewInput,
    svgAtlas: options.svgAtlas,
    graphics: options.graphics,
    raster: options.textRaster,
    textFonts: options.text,
    textEntry: options.textEntry ?? options.services?.textEntry,
    portal: (element, key) => root.portal(element, key),
    viewport: options.viewport,
    uiResolution: options.uiResolution,
    placement: (id) => committed.placements.get(id),
    placementId: (tag) => committed.placedTags.get(tag),
    whenCommitted: whenNativeCommitted,
    runSync: (work) => root.runSync(work),
    hasNativeFocusRouter: !!port.publishFocusTable,
    presentScroll: (layers) =>
      !lifetime.retired && presentScrollLayers({ committed, overrides, root: () => root }, layers),
    cancelInput() {
      focus.fence();
      options.input?.cancelPendingInput();
    },
    dispatchFocus: (id, focused) => {
      if (!focused) announcer.blur(id);
      const cancelled = dispatchNativeFocus(
        committed.placements,
        id,
        focused,
        () => !lifetime.retired,
      );
      // Native focus can reveal a layer before its target's callbacks run. A
      // cancelled or stopped default leaves every scroller at its JS offset.
      if (focused && cancelled && port.publishFocusTable && !lifetime.retired) {
        const layers: string[] = [];
        for (
          let node = committed.placements.get(id)?.node;
          node;
          node = committed.walk?.parents.get(node)?.parent
        ) {
          const layout = node.props.layout;
          if (layout?.focusScroll?.inferred && layout.view?.nativeID)
            layers.push(layout.view.nativeID);
        }
        if (layers.length) root.restoreScrollFields(scrollFields(layers));
      }
    },
    requestFocus: focus.requestFocus,
    registerFocusGuide: focus.registerFocusGuide,
    focusTopologyChanged: focus.topologyChanged,
    restoreScroll(id) {
      root.restoreScrollFields(scrollFields([id]));
    },
    forgetScroll(id) {
      for (const [node, field] of scrollFields([id]))
        forgetAppliedFields(root, node.handle, [field]);
    },
    focusScrollExtent(id, layerId) {
      const walk = committed.walk,
        node = committed.placements.get(id)?.node,
        layer = committed.placements.get(layerId)?.node;
      return walk && node && layer ? contentExtent(walk, node, layer) : undefined;
    },
    announceFocus(id) {
      announcer.speak(id);
    },
    setNativeProps(id, props) {
      const change = overrides.set(id, props);
      // A nextFocus link can change here, without a commit.
      focus.topologyChanged();
      const placement = committed.placements.get(id);
      if (
        change.opacityOnly &&
        change.opacity !== undefined &&
        placement &&
        tryUpdateCommittedOpacity(root, placement.handle, change.opacity)
      )
        return;
      const ref = placement?.handle.nativeRef;
      const opacity = change.opacity;
      if (ref && opacity !== undefined) scene.batch(() => scene.set(ref, "opacity", opacity));
      if (ref && (opacity !== undefined || change.presentation || change.dimensions))
        root.refreshNative();
    },
    videoCommand(id, fields) {
      mediaCommand("video", id, fields);
    },
    soundEffectCommand(id, field) {
      const ref = committed.placements.get(id)?.handle.nativeRef;
      if (lifetime.retired || !ref || ref.type !== "soundEffect")
        throw new RokuHostError("C31_AUDIO_RETIRED", "The SoundEffect surface is not mounted");
      port.batch(() => {
        if ("control" in field) port.set(ref, "control", field.control);
        else port.set(ref, "volume", field.volume);
      });
    },
    audioCommand(id, fields) {
      mediaCommand("audio", id, fields);
    },
  };

  const scene =
    typeof __RNR_NATIVE_TEXT__ !== "undefined" && __RNR_NATIVE_TEXT__
      ? withLabelShadows(port)
      : port;
  const root = createPreparedSceneRoot(scene, options.onError, {
    strictMode: options.strictMode,
    cancelPendingFields: () => rasters.invalidate(),
    inlineTextLines: (node) => inlineLines.get(node) ?? [],
    prepareFields: (tree, reactCommit, changes, unapplied, structure) =>
      prepareFields(tree, reactCommit, changes, unapplied, structure),
    afterIdleCommit() {
      // Components read their latest props when the router asks, so a render that changed
      // no node can still change what the focus table answers.
      void Promise.resolve().then(() => {
        if (!lifetime.retired) focus.renderSettled();
      });
    },
    handover(tree) {
      const plan = plans.get(tree);
      if (plan) focus.handover(plan);
    },
    afterCommit(tree) {
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        console.log("RNR_T after-commit " + Date.now());
      // The idle layouts below were planned from the previous commit.
      focus.cancelPrefetch();
      const plan = plans.get(tree);
      if (typeof __DEV__ !== "undefined" && __DEV__)
        focus.noteCommit(plan?.fields, committed.walk?.bases);
      // A discarded or failed native commit never updates the committed layout.
      committed.walk = plan?.walk;
      if (committed.walk) applyRetainedWalk(committed.walk);
      rasters.commit(tree);
      publishPlacements(plan);
      reportLabFocus?.();
      const generation = ++lifetime.publication;
      publications.publish(
        root,
        () => !lifetime.retired && generation === lifetime.publication,
        plan?.callbacks ?? [],
        focus.retryDeferred,
      );
    },
  });

  type PreparedFields = ReadonlyMap<SceneTreeElement, SceneFields>;
  // RNR_STARTUP_TRACE builds mark the stages of the first commit only.
  let traceFirstCommit = true;
  let perfPass!: number;
  RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__) perfPass = 0;
  function prepareFields(
    tree: readonly SceneTreeElement[],
    reactCommit: boolean | undefined,
    changes: ReadonlySet<SceneTreeElement> | undefined,
    /** The commit before this one never applied: `changes` includes what it changed. */
    unapplied = false,
    /** Elements that gained or lost children since the last applied commit. */
    structure?: SceneStructure,
    fontRecovery: "retry" | "fallback" | "none" = "retry",
    /** Kept subtrees that did not apply: this preparation lays them out in full. */
    unkeep: ReadonlySet<SceneTreeElement> = new Set(),
  ): PreparedFields | Promise<PreparedFields> {
    const pass = rasters.begin(tree, () => lifetime.retired);
    const fail = (error: unknown): PreparedFields | Promise<PreparedFields> => {
      // Roku can drop a prepared font after a resume or during native video.
      // When the text provider marks its fonts for replacement, prepare the
      // current tree once more; the failed pass first releases its leases.
      const recover =
        fontRecovery !== "none" &&
        pass.current &&
        (fontRecovery === "retry"
          ? options.text.recoverReadiness?.(error)
          : options.text.recoverReadiness?.(error, true)) === true;
      if (!recover) return pass.fail(error);
      try {
        pass.fail(error);
      } catch {
        // The retry below replaces this failure.
      }
      return prepareFields(
        tree,
        reactCommit,
        changes,
        unapplied,
        structure,
        fontRecovery === "retry" ? "fallback" : "none",
        unkeep,
      );
    };
    /** Prepare the tree again without the kept subtrees that did not apply. */
    const without = (roots: readonly SceneTreeElement[]) => {
      try {
        pass.fail(new Error("A kept subtree did not apply"));
      } catch {
        // The preparation below replaces this one.
      }
      return prepareFields(
        tree,
        reactCommit,
        changes,
        unapplied,
        structure,
        fontRecovery,
        new Set([...unkeep, ...roots]),
      );
    };
    let passId!: number;
    RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      passId = ++perfPass;
    const traced = traceFirstCommit;
    traceFirstCommit = false;
    const finish = () => {
      if (!pass.current) return new Map<SceneTreeElement, SceneFields>();
      if (traced) startupMark("commit-preparations-ready");
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        console.log("RNR_T prepared-p" + passId + " " + Date.now());
      const solved = layout.solve();
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        console.log("RNR_T solved-p" + passId + " " + Date.now());
      if (traced) startupMark("commit-layout-solved");
      if (solved.retry) {
        // What came and went cannot be planned from the committed walk: plan it in full.
        try {
          pass.fail(new Error("A commit was planned in full"));
        } catch {
          // The preparation below replaces this one.
        }
        return prepareFields(tree, reactCommit, undefined, unapplied, undefined, fontRecovery);
      }
      if (solved.unkept.size) return without([...solved.unkept]);
      let plan: ReturnType<typeof planFields>;
      try {
        plan = planFields(fieldContext, tree, solved, changes, pass);
      } catch (error) {
        if (error instanceof KeptSubtreeMismatch) return without(error.roots);
        throw error;
      }
      if (traced) startupMark(`commit-fields-planned-${plan.rasters.length}-rasters`);
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        console.log(
          "RNR_T planned-p" + passId + " rasters=" + plan.rasters.length + " " + Date.now(),
        );
      plans.set(tree, plan);
      const reuse = () => {
        if (plan.stableGeometry) reuseSceneGeometry(plan.fields, plan.fieldBase);
        else if (plan.kept.size) reuseKeptSubtrees(plan.fields, plan.kept);
        return plan.fields;
      };
      // Pending paint completes the planned fields of the nodes it belongs to.
      return plan.rasters.length || plan.displayFonts.length
        ? Promise.all([...plan.rasters, ...plan.displayFonts]).then(reuse)
        : reuse();
    };
    let layout: LayoutPass;
    try {
      if (traced) startupMark("commit-prepare-start");
      layout = new LayoutPass(
        layoutContext,
        tree,
        reactCommit,
        changes,
        unkeep,
        unapplied,
        structure,
      );
      const { preparations } = layout;
      if (traced) startupMark(`commit-preparations-${preparations.length}`);
      const prepared = preparations.length ? Promise.all(preparations).then(finish) : finish();
      return prepared instanceof Promise ? prepared.catch(fail) : prepared;
    } catch (error) {
      return fail(error);
    }
  }

  /** Apply a commit's placements and forget state of views that left. */
  function publishPlacements(plan: FieldPlan | undefined) {
    const { placements } = committed;
    let rebuildTags = true;
    if (plan?.local) {
      rebuildTags = false;
      for (const id of plan.removedIds)
        if (placements.delete(id)) {
          rebuildTags = true;
          focus.placementsChanged();
        }
      for (const [id, placement] of plan.placements) {
        const previous = placements.get(id);
        if (previous?.nativeTag !== placement.nativeTag) rebuildTags = true;
        if (!sameForNavigation(previous, placement)) focus.placementsChanged();
        placements.set(id, placement);
      }
    } else {
      committed.placements = plan?.placements ?? new Map<string, NativePlacement>();
      focus.placementsChanged();
    }
    announcer.retainPlaced();
    for (const [id, previous] of committed.deliveredLayouts)
      if (committed.placements.get(id)?.handle !== previous.handle)
        committed.deliveredLayouts.delete(id);
    if (rebuildTags) {
      const previous = committed.placedTags;
      const next = new Map<number, string>();
      let renamed: Map<string, string> | undefined;
      for (const [id, placement] of committed.placements) {
        if (placement.nativeTag == null) continue;
        next.set(placement.nativeTag, id);
        const old = previous.get(placement.nativeTag);
        if (old !== undefined && old !== id) (renamed ??= new Map()).set(old, id);
      }
      committed.placedTags = next;
      if (renamed) options.input?.placementsRenamed(renamed);
    }
    overrides.retainOnly(committed.placements);
  }

  const cleanup = new RetryableCleanup();
  const audioResources = new AudioResources();
  const audioView = createElement(AudioResourceView, { host: audioResources });
  const releaseEnvironment = bindNativeEnvironment({ ...options, audioResources });
  let releaseInput: (() => void) | undefined;
  let releaseNavigation: (() => void) | undefined;
  let releaseKeys: (() => void) | undefined;
  try {
    releaseInput = options.input?.bindRenderer(root.runSync, {
      run: root.runDeferred,
      settle: root.settleDeferred,
      placementId: host.placementId,
      placementTag: (id) => committed.placements.get(id)?.nativeTag,
    });
    releaseNavigation = options.input?.bindNavigation(focus.navigate);
    releaseKeys = options.input?.subscribeActivity((kind) => {
      if (kind === "key") focus.cancelPrefetch();
      else if (kind === "settled") focus.inputSettled();
      else {
        focus.focusObserved();
        reportLabFocus?.();
      }
    });
  } catch (error) {
    releaseInput?.();
    releaseNavigation?.();
    releaseKeys?.();
    releaseEnvironment();
    throw error;
  }
  const releaseImageProbe = registerImageProbe(
    createImageProbe(
      port,
      () => !lifetime.retired,
      options.graphics?.textureBounds ?? options.viewport,
    ),
  );
  const syncActivity = () => {
    const active = systemAllowsInput(options);
    if (!active) focus.fence();
    options.input?.setActive(active);
  };
  syncActivity();
  const releaseLab =
    options.labFocus === "spatial-navigation" && reportLabFocus
      ? subscribeSpatialFocus(reportLabFocus)
      : undefined;
  const releaseActivity = options.system?.subscribe((event) => {
    if (event.type === "appState") syncActivity();
    announcer.systemChanged(event);
  });
  return {
    render(element: ReactNode) {
      root.render(createElement(NativeHostContext.Provider, { value: host }, element, audioView));
    },
    runSync: root.runSync,
    flush: root.flush,
    refreshNative: root.refreshNative,
    whenCommitted: whenNativeCommitted,
    portal: root.portal,
    unmount() {
      if (cleanup.busy || (lifetime.retired && cleanup.empty)) return;
      cleanup.run((attempt) => {
        if (lifetime.retired) return;
        // Revoke host authority before React cleanup can reenter retirement.
        // The renderer owns its one unmount attempt; provider/resource cleanup
        // remains independently retryable if that attempt reports an error.
        lifetime.retired = true;
        releaseLab?.();
        lifetime.publication++;
        focus.fence();
        focus.retire();
        rasters.invalidate();
        attempt(() => root.unmount(), false);
        cleanup.add(releaseInput);
        cleanup.add(releaseNavigation);
        cleanup.add(releaseKeys);
        cleanup.add(releaseActivity);
        cleanup.add(() => audioResources.dispose());
        cleanup.add(releaseEnvironment);
        cleanup.add(releaseImageProbe);
        committed.placements.clear();
        committed.placedTags.clear();
        overrides.clear();
        committed.deliveredLayouts.clear();
        announcer.clear();
        cleanup.add(() => layoutTree.dispose());
        cleanup.add(() => options.text.dispose?.());
        cleanup.add(() => rasters.releaseAll());
        cleanup.add(() => options.textRaster?.dispose());
      });
    },
    get mounted() {
      return root.mounted;
    },
  };
}
