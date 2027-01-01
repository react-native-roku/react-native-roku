import { createElement, type ReactNode } from "react";
import { AudioResources, AudioResourceView } from "../media/imperativeAudio";
import { mediaCommands } from "./media";
import { createFocusRequests } from "../react-native/root/focusRequests";
import { NativeOverrides, type FocusDirection } from "../react-native/root/nativeOverrides";
import { Announcer, systemAllowsInput } from "../react-native/root/announcer";
import { presentScrollLayers } from "../react-native/root/scrollPresentation";
import {
  contentExtent,
  nestedMaskShifts,
  type ScrollAlignment,
} from "../react-native/root/scrollPlans";
import { bindNativeEnvironment } from "../react-native/environment";
import { findNodeHandle } from "../react-native/nativeViewHandle";
import { collectionSpace, type CollectionSpace } from "../react-native/nativeLayout";
import { NativeHostContext, type NativeHostContextValue } from "../react-native/nativeHostContext";
import { dispatchNativeFocus } from "../react-native/focusEvents";
import { labFocusReporter } from "../react-native/root/labFocus";
import { subscribeSpatialFocus } from "../react-native/root/spatialActive";
import { createImageProbe, registerImageProbe } from "../react-native/imageProbe";
import { RetryableCleanup } from "../react-native/root/disposal";
import type { CreateNativeRoot } from "./engine.types";
import { DirectScene } from "./scene";
import { createDirectReconciler } from "./reconciler";
import { DirectFocusPresentation, directTitle } from "./focusPresentation";
import { preparedSpatialFocus } from "./spatialFocus";
import { CornerMask, type FieldTarget } from "./compactPaint";
import { DirectPlacements } from "./placements";
declare const __DEV__: boolean;
import { hintTitleNotPresented } from "../react-native/root/focusHints";
import { setStyle } from "./fields";
import { nodeForHandle, emptyStyle, FIELDS, STYLE, type Element } from "./node";
import { withLabelShadows } from "../renderer/labelShadows";
import { fieldWriters } from "../renderer/fieldWriter";
import type { SceneValue } from "../scene/sceneGraph.types";

declare const __RNR_NATIVE_TEXT__: boolean;

function fillingList(owner: Element) {
  for (let cell = owner.parent; cell; cell = cell.parent) {
    if (!cell.props.layout?.layoutOnlyCell) continue;
    // A generated spacer on either edge reports the committed window.
    const row = cell.parent;
    if (!row) return false;
    for (const child of row.children) {
      if (child.kind !== "element") continue;
      const space = child.props.layout?.style?.[collectionSpace as never] as
        CollectionSpace | undefined;
      if (!space) continue;
      if (space.before === "filling" || space.after === "filling") return true;
      break;
    }
  }
  return false;
}

export const createDirectRoot: CreateNativeRoot = (port, options) => {
  const paintPort =
    typeof __RNR_NATIVE_TEXT__ !== "undefined" && __RNR_NATIVE_TEXT__
      ? Object.assign(withLabelShadows(port), {
          createBitmapLabel: port.createBitmapLabel?.bind(port),
        })
      : port;
  const scene = new DirectScene(paintPort, options);
  const root = createDirectReconciler(scene);
  const whenIssued = root.whenCommitted.bind(root, true);
  const committed = new DirectPlacements();
  scene.maskReply = (mask, notify, value) => {
    // A list can be rendering more cells while its focused content is
    // still hidden by a mask. Publish that reply before finishing the batch.
    const input = options.input;
    const id = input?.focusedID;
    if (id && !input.inputPending && !scene.underCover(mask)) {
      const owner = committed.owners.get(id);
      for (let at = mask.parent; at; at = at.parent) {
        if (at !== owner) continue;
        if (fillingList(at)) {
          root.runDeferred(() => notify(value));
          return;
        }
        break;
      }
    }
    notify(value);
  };
  const lifetime = { retired: false, publication: 0 };
  const overrides = {
    get empty() {
      return !scene.overridden?.size;
    },
    focusTarget(id: string, direction: FocusDirection) {
      if (!scene.overridden?.size) return;
      const owned = (committed.get(id)?.node as Element | undefined)?.overrides;
      return owned?.values.focusTarget(owned.id, direction);
    },
  };
  const focus = createFocusRequests({
    port,
    options,
    lifetime,
    committed,
    overrides,
    root: () => root,
    whenCommitted: whenIssued,
    preparedSpatialFocus: preparedSpatialFocus(),
    focusCandidates: committed.focusCandidates.bind(committed),
    recoveryCandidate: committed.recoveryCandidate.bind(committed),
    submitReturn: (target, writes, hold) => previews.submit(writes, target, hold, true),
    watchTitle(target) {
      scene.beforeIssue = target
        ? (nodes) => {
            if (options.input?.focusedID !== target) return;
            scene.beforeIssue = undefined;
            for (const node of nodes) {
              const id = node.props.layout?.id;
              if (!id || node.type !== "label" || typeof node.applied.text !== "string") continue;
              if (
                node.pendingFields?.some(
                  (change) =>
                    change.key === "text" &&
                    typeof change.value === "string" &&
                    change.value !== node.applied.text,
                )
              ) {
                if (typeof __DEV__ !== "undefined" && __DEV__) hintTitleNotPresented(id, target);
                return;
              }
            }
          }
        : undefined;
    },
    presentedLabel: (walk, id) => directTitle(committed, walk, id),
    paint: {
      get settled() {
        return !scene.commitPending;
      },
    },
  });
  const announcer = new Announcer(
    options,
    committed,
    () => !lifetime.retired && systemAllowsInput(options),
  );
  const lab =
    options.labFocus &&
    labFocusReporter(
      options.labFocus,
      () => committed.placements,
      () => options.input?.focusedID ?? null,
    );
  const pendingFocus = {
    placements: { get: (id: string) => committed.pending(id) },
    removedIds: committed.removedIDs,
  };
  scene.beforeRemoval = () => focus.handover(pendingFocus);
  scene.beforeFields = committed.reserve.bind(committed);
  const reconcileInput = options.input?.reconcileTargets.bind(options.input);
  scene.published = (nodes, removed) => {
    let reconcile: typeof reconcileInput;
    // The placement set loses a removed ID when its replacement takes it.
    if (removed.length) focus.nodesRemoved(removed);
    const callbacks = committed.publish(nodes, removed);
    if (scene.revealedLayouts) {
      for (const node of scene.revealedLayouts) callbacks.push(node);
      scene.revealedLayouts = undefined;
    }
    if (committed.renamed) options.input?.placementsRenamed(committed.renamed);
    if (nodes.length || removed.length) {
      lifetime.publication++;
      if (committed.eligibilityChanged) reconcile = reconcileInput;
      if (committed.navigationChanged) focus.placementsChanged();
      focus.retryDeferred(
        !scene.syncEntryDepth && committed.navigationChanged,
        scene.needsFocusRepair(committed.renamed ? undefined : focus.tableReferences),
      );
    } else focus.renderSettled(false);
    const speech = committed.speech;
    if (callbacks.length || speech?.pending.size) {
      const generation = lifetime.publication;
      scene.pendingLayouts++;
      queueMicrotask(() => {
        try {
          if (
            speech &&
            speech === committed.speech &&
            speech.pending.size &&
            !lifetime.retired &&
            generation === lifetime.publication
          ) {
            const nodes = Array.from(speech.pending);
            const focused = options.input?.focusedID;
            const current = () =>
              !lifetime.retired &&
              lifetime.publication === generation &&
              speech === committed.speech;
            const entries = committed.speechEntries(nodes, focused);
            if (focused && nodes.some((node) => node.placementID === focused))
              announcer.refreshFocus(focused);
            if (current()) announcer.announceLiveRegions(focused, current, entries);
            // A reentrant publication inherits the unprocessed regions. The shared
            // announcer deduplicates any messages that were already delivered.
            if (current()) speech.pending.clear();
          }
          if (callbacks.length && !lifetime.retired)
            root.runSync(() => committed.deliver(callbacks));
        } catch (error) {
          scene.error = error instanceof Error ? error : new Error(String(error));
        } finally {
          scene.pendingLayouts--;
        }
        if (!scene.pendingLayouts && scene.layoutWaiters) {
          // Layout effects can queue a scroll against the issued tree. Deliver its
          // resulting layout before releasing public commit observers.
          queueMicrotask(() => {
            if (scene.pendingLayouts || !scene.layoutWaiters) return;
            const waiters = scene.layoutWaiters;
            scene.layoutWaiters = undefined;
            for (const waiter of waiters) {
              if (scene.error) waiter.reject(scene.error);
              else waiter.resolve();
            }
          });
        }
      });
    }
    lab?.();
    return reconcile;
  };
  const write = (node: FieldTarget, key: string, value: SceneValue) => {
    if (!node.ref || Object.is(value, node.applied[key])) return;
    port.set(node.ref, key, value);
    node.applied[key] = value;
    // The confirming commit sees an already-applied field. Carry the geometry
    // invalidation through to its publication, including descendants of a scroll layer.
    if (
      key === "translation" ||
      key === "visible" ||
      key === "scale" ||
      key === "rotation" ||
      key === "scaleRotateCenter" ||
      key === "focusable"
    )
      committed.presentationChanged(
        node instanceof CornerMask ? node.owner : node,
        (key === "visible" || key === "focusable") && value === false,
      );
  };
  const previews = new DirectFocusPresentation(
    scene,
    () => !lifetime.retired && root.mounted,
    write,
  );
  fieldWriters.set(root, {
    canSubmitFocusPresentation: previews.ready,
    trySubmitFocusPresentation: (target, writes, hold) => previews.submit(writes, target, hold),
    trySubmitSceneFields(writes) {
      let moving: ScrollAlignment[] | undefined;
      for (const { node, fields } of writes) {
        if ((node as Element).relativeMasks?.size && Array.isArray(fields.translation))
          (moving ??= []).push({
            layer: node,
            translation: fields.translation as unknown as readonly [number, number],
          });
      }
      if (!moving) return previews.submit(writes);
      const shifted = nestedMaskShifts(committed.walk, moving);
      return previews.submit([
        ...writes,
        ...shifted.map(({ mask, maskOffset }) => ({ node: mask, fields: { maskOffset } })),
      ]);
    },
    tryUpdateCommittedOpacity(handle, opacity) {
      const node = nodeForHandle.get(handle);
      if (!node?.ref || node.scene !== scene) return false;
      write(node, "opacity", opacity);
      return true;
    },
    forgetAppliedFields(handle, fields) {
      const node = nodeForHandle.get(handle);
      if (node?.scene === scene) for (const key of fields) delete node.applied[key];
    },
    restoreScrollFields: root.restoreScrollFields,
  });
  function scrollFields(id: string) {
    const fields: [FieldTarget, "translation" | "maskOffset"][] = [];
    const layer = committed.get(id)?.node as Element | undefined;
    if (layer) {
      fields.push([layer, "translation"]);
      if (layer.relativeMasks)
        for (const mask of committed.masks(layer)) fields.push([mask, "maskOffset"]);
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
          const placement = committed.get(id);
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
    viewport: options.viewport,
    uiResolution: options.uiResolution,
    svgAtlas: options.svgAtlas,
    graphics: options.graphics,
    raster: options.textRaster,
    textFonts: options.text,
    textEntry: options.textEntry ?? options.services?.textEntry,
    portal: root.portal,
    placement: committed.get.bind(committed),
    placementId: committed.placedTags.get.bind(committed.placedTags),
    whenCommitted: whenIssued,
    whenCollectionUncovered(id, wake) {
      if (!scene.coveredScreens) return;
      const screen = scene.boundary(committed.owners.get(id));
      if (!screen || scene.prepareCollectionUnderCover(screen)) return;
      const wakeups = (screen.collectionWakeups ??= new Set());
      wakeups.add(wake);
      return () => wakeups.delete(wake);
    },
    runSync: root.runSync,
    hasNativeFocusRouter: !!port.publishFocusTable,
    presentScroll: (layers) =>
      presentScrollLayers({ committed, overrides, root: () => root }, layers),
    cancelInput() {
      focus.fence();
      options.input?.cancelPendingInput();
    },
    dispatchFocus(id, focused) {
      if (!focused) announcer.blur(id);
      const cancelled = dispatchNativeFocus(
        committed.placements,
        id,
        focused,
        () => !lifetime.retired,
      );
      if (focused && cancelled && port.publishFocusTable && !lifetime.retired) {
        const fields: [FieldTarget, "translation" | "maskOffset"][] = [];
        for (let at = committed.get(id)?.node as Element | undefined; at; at = at.parent) {
          const layout = at.props.layout;
          if (layout?.focusScroll?.inferred && layout.view?.nativeID)
            fields.push(...scrollFields(layout.view.nativeID));
        }
        if (fields.length) root.restoreScrollFields(fields);
      }
    },
    requestFocus: focus.requestFocus,
    registerFocusGuide: focus.registerFocusGuide,
    focusTopologyChanged: focus.topologyChanged,
    restoreScroll(id) {
      root.restoreScrollFields(scrollFields(id));
    },
    forgetScroll(id) {
      for (const [node, key] of scrollFields(id)) delete node.applied[key];
    },
    focusScrollExtent(id, layer) {
      const node = committed.get(id)?.node,
        owner = committed.get(layer)?.node;
      return node && owner ? contentExtent(node, owner) : undefined;
    },
    announceFocus(id) {
      if (committed.speech) committed.focusSpeech(id);
      announcer.speak(id);
    },
    setNativeProps(id, props, view) {
      const placement = committed.get(id);
      const node = (!view || placement?.view === view ? placement?.node : undefined) as
        Element | undefined;
      let owned = node?.overrides ?? (view && scene.pendingOverrides?.get(view));
      if (!owned) {
        owned = { id, values: new NativeOverrides() };
        if (node) {
          owned.values.declareStyle(id, node.props.layout?.style ?? emptyStyle);
          owned.values.presentation(id, node.props.layout ?? {});
        }
      }
      const change = owned.values.set(owned.id, props);
      if (!node) {
        if (view) (scene.pendingOverrides ??= new WeakMap()).set(view, owned);
        return;
      }
      if (!node.overrides) {
        node.overrides = owned;
        (scene.overridden ??= new Set()).add(node);
      }
      if (change.opacityOnly && change.opacity !== undefined && !scene.underCover(node)) {
        setStyle(node);
        port.batch(() => write(node, "opacity", change.opacity!));
      } else if (change.geometry || change.presentation || change.opacity !== undefined) {
        scene.mark(node, FIELDS | STYLE);
        if (node.flags && !scene.commitPending && !scene.issuing) root.refreshNative();
      }
      focus.topologyChanged();
    },
    ...mediaCommands(port, committed, lifetime),
  };
  const cleanup = new RetryableCleanup();
  const audioResources = new AudioResources();
  let application: ReactNode;
  let audioView: ReactNode;
  function render() {
    root.render(
      audioView
        ? createElement(NativeHostContext.Provider, { value: host }, application, audioView)
        : createElement(NativeHostContext.Provider, { value: host }, application),
    );
  }
  // AudioResources publishes its initial decoder list after React returns.
  // Only applications that open an imperative decoder mount its subscription.
  try {
    const firstAudio = audioResources.subscribe(() => {
      if (lifetime.retired) return;
      firstAudio();
      audioView = createElement(AudioResourceView, { host: audioResources });
      render();
    });
    cleanup.add(bindNativeEnvironment({ ...options, audioResources }));
    cleanup.add(() => audioResources.dispose());
    const input = options.input;
    if (input) {
      cleanup.add(
        input.bindRenderer(root.runSync, {
          run: root.runDeferred,
          settle: root.settleDeferred,
          inputSettled: focus.inputSettled,
          placementId: host.placementId,
          placementTag: committed.tag.bind(committed),
          registeredTargets: (targets) => {
            committed.registrations = targets;
          },
        }),
      );
      cleanup.add(input.bindNavigation(focus.navigate));
      cleanup.add(
        input.subscribeActivity((kind) => {
          if (kind === "key") {
            scene.foregroundDefaultPending = false;
            focus.cancelPrefetch();
          } else if (kind === "settled") focus.inputSettled?.();
          else {
            focus.focusObserved();
            lab?.();
          }
        }),
      );
    }
    const system = options.system?.getSnapshot();
    if (system?.screenReader) {
      committed.reader(true);
      committed.retireSpeech = (id) => announcer.retainPlaced(id);
    }
    input?.setActive(system?.appState !== "background" && system?.appState !== "inactive");
    if (options.labFocus === "spatial-navigation" && lab) cleanup.add(subscribeSpatialFocus(lab));
    cleanup.add(
      registerImageProbe(
        createImageProbe(
          port,
          () => !lifetime.retired,
          options.graphics?.textureBounds ?? options.viewport,
        ),
      ),
    );
    cleanup.add(
      options.system?.subscribe((event) => {
        if (event.type === "appState") {
          const active = systemAllowsInput(options);
          if (!active) focus.fence();
          input?.setActive(active);
        }
        if (event.type === "screenReader") {
          committed.reader(event.value === true);
          committed.retireSpeech ??= (id) => announcer.retainPlaced(id);
        }
        if (committed.speech && event.type === "appState" && event.value === "active")
          committed.speech.modalChanged();
        if (committed.speech && (event.type === "screenReader" || event.type === "appState"))
          committed.focusSpeech(options.input?.focusedID ?? undefined);
        announcer.systemChanged(event);
      }),
    );
  } catch (error) {
    // The attempted root may have bound its environment before input admission
    // failed. Leave the previously mounted renderer and all its services live.
    lifetime.retired = true;
    try {
      cleanup.run((attempt) => {
        fieldWriters.delete(root);
        attempt(root.unmount, false);
      });
    } catch {
      // Keep the initial admission error after attempting every release.
    }
    throw error;
  }
  return {
    render(element: ReactNode) {
      application = element;
      render();
    },
    portal: root.portal,
    runSync: root.runSync,
    flush: root.flush,
    refreshNative() {
      scene.refreshAuthoredStyles();
      scene.invalidateExternalMetrics();
      if (scene.overridden) {
        for (const node of scene.overridden) {
          const declared = node.props.layout?.style;
          for (const key of ["opacity", "width", "height"] as const)
            if (key in node.applied && node.style[key] !== declared?.[key])
              (node.uncertainFields ??= new Set()).add(key);
          scene.mark(node, FIELDS | STYLE);
        }
      }
      root.refreshNative();
    },
    whenCommitted: root.whenCommitted,
    get mounted() {
      return root.mounted;
    },
    unmount() {
      if (cleanup.busy || (lifetime.retired && cleanup.empty)) return;
      const primary = !lifetime.retired && scene.error;
      try {
        cleanup.run((attempt) => {
          if (lifetime.retired) return;
          scene.leaseCleanup = cleanup;
          application = audioView = undefined;
          lifetime.retired = true;
          focus.fence();
          focus.retire();
          previews.dispose();
          fieldWriters.delete(root);
          scene.published = undefined;
          scene.beforeRemoval = undefined;
          scene.beforeFields = undefined;
          attempt(() => {
            root.unmount();
            if (scene.leaseFailure) throw scene.leaseFailure.error;
          }, false);
          announcer.clear();
          cleanup.add(() => options.text.dispose?.());
          cleanup.add(() => options.textRaster?.dispose());
        });
      } catch (error) {
        throw primary || error;
      }
    },
  };
};
