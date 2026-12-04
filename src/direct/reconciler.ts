import { createContext, version, type ReactNode } from "react";
import Reconciler from "react-reconciler";
import {
  ConcurrentRoot,
  DefaultEventPriority,
  DiscreteEventPriority,
  NoEventPriority,
} from "react-reconciler/constants";
import type { SceneElementProps, SceneHandle } from "../renderer/SceneRoot";
import { RokuHostError } from "../scene/sceneGraph.types";
import { type Element, type TextChild, FIELDS } from "./node";
import { DirectScene } from "./scene";
import type { NativeReconcilerRoot } from "./engine.types";

declare const __RNR_PERF_TRACE__: boolean;

type HostConfig = Reconciler.HostConfig<
  string,
  SceneElementProps,
  DirectScene,
  Element,
  TextChild,
  never,
  never,
  never,
  SceneHandle,
  Readonly<Record<string, never>>,
  never,
  ReturnType<typeof setTimeout>,
  -1,
  null
>;
let priority: Reconciler.EventPriority = NoEventPriority;
const context = Object.freeze({});
const types = new Set([
  "group",
  "rectangle",
  "label",
  "poster",
  "multiStyleLabel",
  "inlineText",
  "maskGroup",
  "effect",
  "font",
  "video",
  "audio",
  "soundEffect",
  "contentNode",
  "RNRAnimatedImage",
]);
const config: HostConfig & { rendererVersion: string; rendererPackageName: string } = {
  rendererVersion: version,
  rendererPackageName: "react-native-roku",
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: true,
  createInstance(type, props, root) {
    if (!types.has(type))
      throw new RokuHostError(
        "UNSUPPORTED_NODE",
        "Scene node " + type + " has no admitted renderer",
      );
    return root.create(type, props);
  },
  createTextInstance: (text) => ({ kind: "text", text, hidden: false }),
  appendInitialChild: (parent, child) => parent.scene.insert(parent, child),
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  getRootHostContext: () => context,
  getChildHostContext: (c) => c,
  getPublicInstance: (node) => (node.kind === "element" ? node.handle : { nativeRef: null }),
  prepareForCommit() {
    if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      console.log("RNR_T react-commit-start " + Date.now());
    return null;
  },
  resetAfterCommit(scene) {
    try {
      scene.flush();
      scene.error = undefined;
      if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        console.log(
          "RNR_T react-commit-end s=" +
            scene.lastStructural +
            " n=" +
            scene.visits +
            " " +
            Date.now(),
        );
    } catch (reason) {
      const error = reason instanceof Error ? reason : new Error(String(reason));
      scene.error = error;
      if (scene.options.onError?.(error, "uncaught") === true) scene.error = undefined;
    }
  },
  appendChild: (p, n) => p.scene.insert(p, n),
  appendChildToContainer: (s, n) => s.insert(s.root, n),
  insertBefore: (p, n, b) => p.scene.insert(p, n, b),
  insertInContainerBefore: (s, n, b) => s.insert(s.root, n, b),
  removeChild: (p, n) => p.scene.remove(p, n),
  removeChildFromContainer: (s, n) => s.remove(s.root, n),
  commitUpdate: (n, _t, _old, next) => n.scene.update(n, next),
  commitTextUpdate(n, _old, text) {
    n.text = text;
    n.parent?.scene.textChanged(n.parent);
  },
  resetTextContent(n) {
    while (n.children.length) n.scene.remove(n, n.children[n.children.length - 1]);
  },
  hideInstance(n) {
    n.hidden = true;
    n.scene.mark(n, FIELDS);
  },
  unhideInstance(n) {
    n.hidden = false;
    n.scene.mark(n, FIELDS);
  },
  hideTextInstance(n) {
    n.hidden = true;
    n.parent?.scene.textChanged(n.parent);
  },
  unhideTextInstance(n) {
    n.hidden = false;
    n.parent?.scene.textChanged(n.parent);
  },
  clearContainer(s) {
    while (s.root.children.length) s.remove(s.root, s.root.children[s.root.children.length - 1]);
  },
  preparePortalMount: () => undefined,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  supportsMicrotasks: true,
  scheduleMicrotask: (callback) => queueMicrotask(callback),
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: () => undefined,
  afterActiveInstanceBlur: () => undefined,
  prepareScopeUpdate: () => {
    throw new RokuHostError("UNSUPPORTED_SCOPE", "React Scope requires an adapter");
  },
  getInstanceFromScope: () => null,
  detachDeletedInstance: () => undefined,
  NotPendingTransition: null,
  HostTransitionContext: createContext(null) as unknown as HostConfig["HostTransitionContext"],
  setCurrentUpdatePriority: (p) => {
    priority = p;
  },
  getCurrentUpdatePriority: () => priority,
  resolveUpdatePriority: () => priority || DefaultEventPriority,
  resetFormInstance: () => {
    throw new RokuHostError("UNSUPPORTED_FORM", "DOM forms are not SceneGraph nodes");
  },
  requestPostPaintCallback: (cb) => {
    setTimeout(() => cb(Date.now()), 0);
  },
  shouldAttemptEagerTransition: () => false,
  trackSchedulerEvent: () => undefined,
  resolveEventType: () => null,
  resolveEventTimeStamp: Date.now,
  maySuspendCommit: () => false,
  preloadInstance: () => true,
  startSuspendingCommit: () => undefined,
  suspendInstance: () => undefined,
  waitForCommitToBeReady: () => null,
};
const reconciler = Reconciler(config);
export function createDirectReconciler(scene: DirectScene): NativeReconcilerRoot {
  let mounted = true,
    depth = 0;
  const onError = scene.options.onError;
  const container = reconciler.createContainer(
    scene,
    ConcurrentRoot,
    null,
    scene.options.strictMode ?? false,
    null,
    "roku-",
    (error) => {
      if (onError?.(error, "uncaught") !== true) scene.error = error;
    },
    (error) => onError?.(error, "caught"),
    (error) => onError?.(error, "recoverable"),
    () => undefined,
  );
  const check = () => {
    if (!mounted) throw new RokuHostError("RETIRED_ROOT", "A retired root cannot be reused");
  };
  const flush = () => {
    depth++;
    try {
      reconciler.flushSyncWork();
      reconciler.flushPassiveEffects();
    } finally {
      depth--;
    }
    if (scene.error) throw scene.error;
  };
  function runSync(work: () => void) {
    check();
    if (depth) {
      work();
      return;
    }
    depth++;
    try {
      reconciler.flushSyncFromReconciler(work);
    } finally {
      depth--;
    }
    flush();
  }
  let deferred = false;
  const afters: (() => void)[] = [];
  const settleDeferred = () => {
    if (!deferred) return;
    deferred = false;
    flush();
    for (const after of afters.splice(0)) after();
  };
  return {
    portal(element, key) {
      check();
      return reconciler.createPortal(element, scene, null, key) as unknown as ReactNode;
    },
    render(element) {
      check();
      settleDeferred();
      reconciler.updateContainerSync(element, container, null, null);
      flush();
    },
    flush,
    runSync,
    runDeferred(work, after) {
      check();
      if (depth) {
        work();
        after?.();
        return;
      }
      const old = priority;
      priority = DiscreteEventPriority;
      try {
        work();
      } finally {
        priority = old;
        if (after) afters.push(after);
        if (!deferred) {
          deferred = true;
          queueMicrotask(settleDeferred);
        }
      }
    },
    settleDeferred,
    restoreScrollFields(fields) {
      for (const [entry, key] of fields) {
        const node = entry as Element;
        delete node.applied[key];
        scene.mark(node, FIELDS);
      }
      scene.flush();
    },
    refreshNative() {
      check();
      settleDeferred();
      scene.flush();
    },
    whenCommitted() {
      settleDeferred();
      return scene.error ? Promise.reject(scene.error) : Promise.resolve();
    },
    unmount() {
      if (!mounted) return;
      settleDeferred();
      try {
        reconciler.updateContainerSync(null, container, null, null);
        flush();
      } finally {
        mounted = false;
        scene.layout.dispose();
      }
    },
    get mounted() {
      return mounted;
    },
  };
}
