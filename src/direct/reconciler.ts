import { commitTimers } from "../services/nativeTimers";
import { registerHostViews } from "../react-native/nativeViewHandle";
import { createContext, version, type ReactNode } from "react";
import Reconciler from "react-reconciler";
import {
  ConcurrentRoot,
  DefaultEventPriority,
  DiscreteEventPriority,
  NoEventPriority,
} from "react-reconciler/constants";
import type { SceneElementProps, SceneHandle } from "../renderer/sceneElements";
import { reconcilerError, reconcilerHostDefaults } from "../renderer/reconcilerHostDefaults";
import { RokuHostError, type SceneValue } from "../scene/sceneGraph.types";
import { type Element, type TextChild, FIELDS, STYLE, nodeForHandle } from "./node";
import { CornerMask, type FieldTarget } from "./compactPaint";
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
  never,
  SceneHandle,
  Readonly<Record<string, never>>,
  never,
  ReturnType<typeof setTimeout>,
  -1,
  null,
  undefined,
  never,
  never,
  never,
  never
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
// React runs layout effects after resetAfterCommit. When we own the synchronous
// entry, collect those focus requests before issuing the batch. A new React
// commit always drains its predecessor before mutating even one attached node.
// Scheduler-owned commits have no outer entry and issue inside resetAfterCommit.
function issueCommit(scene: DirectScene) {
  if (!scene.commitPending) return;
  scene.commitPending = false;
  const timers = scene.commitTimers;
  if (timers) {
    scene.commitTimers = undefined;
    commitTimers.current = timers.parent;
    timers.parent = undefined;
  }
  scene.issuing = true;
  let failure: Error | undefined;
  try {
    scene.flush(true);
    if (timers) timers.active = scene.foregroundDefaultPending;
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
    failure = reason instanceof Error ? reason : new Error(String(reason));
    scene.error = failure;
    if (scene.options.onError?.(failure, "uncaught") === true) scene.error = undefined;
  } finally {
    scene.issuing = false;
    const waiters = scene.waiters;
    scene.waiters = undefined;
    if (waiters)
      for (const waiter of waiters) {
        if (failure) waiter.reject(failure);
        else waiter.resolve();
      }
  }
}
const config: HostConfig = {
  rendererVersion: version,
  rendererPackageName: "react-native-roku",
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
  appendInitialChild(parent, child) {
    parent.children.push(child);
    child.parent = parent;
  },
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  getRootHostContext: () => context,
  getChildHostContext: (c) => c,
  getPublicInstance: (node) => (node.kind === "element" ? node.handle : { nativeRef: null }),
  prepareForCommit(scene) {
    issueCommit(scene);
    if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      console.log("RNR_T react-commit-start " + Date.now());
    return null;
  },
  resetAfterCommit(scene) {
    scene.commitPending = true;
    if (!scene.syncEntryDepth) issueCommit(scene);
    else if (scene.removed.length && scene.options.input)
      scene.commitTimers = commitTimers.current = { active: false, parent: commitTimers.current };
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
    if (n.attached) n.scene.mark(n, FIELDS | STYLE);
    else n.scene.textChanged(n);
  },
  unhideInstance(n) {
    n.hidden = false;
    if (n.attached) n.scene.mark(n, FIELDS | STYLE);
    else n.scene.textChanged(n);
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
  NotPendingTransition: null,
  HostTransitionContext: createContext(null),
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
  ...reconcilerHostDefaults,
  // The production linker can specialize these capabilities after the defaults.
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
};
const reconciler = Reconciler(config);
// Keep the only method needed for class refs visible to the Direct build.
// Passing the whole reconciler would retain the unused hydration methods.
registerHostViews((component) => {
  const handle = reconciler.findHostInstance(component);
  return handle ? nodeForHandle.get(handle)?.props.layout?.view : undefined;
});
export function createDirectReconciler(scene: DirectScene): NativeReconcilerRoot & {
  whenCommitted(nativeOnly: true): Promise<void>;
} {
  let mounted = true,
    depth = 0;
  // React can commit an empty recovery tree immediately after reporting an
  // uncaught render error. That successful native batch must preserve the error.
  let renderFailure: Error | undefined;
  const onError = scene.options.onError;
  const container = reconciler.createContainer(
    scene,
    ConcurrentRoot,
    null,
    scene.options.strictMode ?? false,
    null,
    "roku-",
    (value) => {
      const error = reconcilerError(value);
      if (onError?.(error, "uncaught") !== true) renderFailure = error;
    },
    (error) => onError?.(reconcilerError(error), "caught"),
    (error) => onError?.(reconcilerError(error), "recoverable"),
    () => undefined,
    null,
  );
  const check = () => {
    if (!mounted) throw new RokuHostError("RETIRED_ROOT", "A retired root cannot be reused");
  };
  const flush = () => {
    depth++;
    scene.syncEntryDepth++;
    try {
      reconciler.flushSyncWork();
      issueCommit(scene);
      reconciler.flushPassiveEffects();
    } finally {
      scene.syncEntryDepth--;
      issueCommit(scene);
      depth--;
    }
    if (renderFailure) {
      const error = renderFailure;
      renderFailure = undefined;
      throw error;
    }
    if (scene.error) throw scene.error;
  };
  function runSync(work: () => void) {
    check();
    if (depth) {
      work();
      return;
    }
    settleDeferred();
    depth++;
    scene.syncEntryDepth++;
    try {
      reconciler.flushSyncFromReconciler(work);
    } finally {
      scene.syncEntryDepth--;
      issueCommit(scene);
      depth--;
    }
    flush();
  }
  let deferred = false;
  let backgroundFailure: { error: unknown } | undefined;
  let lastHandlerReturned = 0;
  // Native blur and focus from one move can arrive together. A later SDK task
  // must see the earlier handler's state even if its microtask is still queued.
  const sameEventWindowMs = 2;
  const afters: (() => void)[] = [];
  const settleDeferred = (background = false) => {
    if (!deferred) return;
    deferred = false;
    const callbacks = afters.splice(0);
    let failure: { error: unknown } | undefined;
    try {
      flush();
    } catch (error) {
      failure = { error };
    }
    for (const after of callbacks) {
      try {
        after();
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) {
      // An explicit caller receives the error now. A background commit keeps
      // it for callers waiting on JS and native work.
      if (background) backgroundFailure ??= failure;
      else throw failure.error;
    }
  };
  const settleInBackground = settleDeferred.bind(undefined, true);
  // Host effects enqueue imperative work against the issued native tree.
  // Public callers also wait for any layout publications those effects cause.
  function whenCommitted(nativeOnly = false): Promise<void> {
    try {
      settleDeferred();
      const failure = backgroundFailure;
      backgroundFailure = undefined;
      if (failure) throw failure.error;
    } catch (error) {
      return Promise.reject(error);
    }
    const issuing = scene.commitPending || scene.issuing;
    if (!issuing && scene.error) return Promise.reject(scene.error);
    if (nativeOnly || (!issuing && !scene.pendingLayouts))
      return issuing
        ? new Promise<void>((resolve, reject) => (scene.waiters ??= []).push({ resolve, reject }))
        : Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const published = () => {
        if (scene.pendingLayouts) (scene.layoutWaiters ??= []).push({ resolve, reject });
        else resolve();
      };
      if (issuing) (scene.waiters ??= []).push({ resolve: published, reject });
      else published();
    });
  }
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
    flush() {
      if (!mounted) return;
      if (deferred) settleDeferred();
      else flush();
    },
    runSync,
    runDeferred(work, after) {
      check();
      if (depth) {
        work();
        after?.();
        return;
      }
      if (deferred && performance.now() - lastHandlerReturned > sameEventWindowMs) settleDeferred();
      const old = priority;
      depth++;
      priority = DiscreteEventPriority;
      try {
        work();
      } finally {
        priority = old;
        depth--;
        lastHandlerReturned = performance.now();
        if (after) afters.push(after);
        if (!deferred) {
          deferred = true;
          queueMicrotask(settleInBackground);
        }
      }
    },
    settleDeferred,
    restoreScrollFields(fields) {
      check();
      // The router may have written an offset without notifying JavaScript.
      // Reissue the known committed values, including a held preview. Only an
      // unfinished mutation or an unknown field needs the normal computation.
      const writes: { node: FieldTarget; key: string; value: SceneValue }[] = [];
      let recompute = false;
      for (const [entry, key] of fields) {
        const node = entry as FieldTarget;
        const owner = node instanceof CornerMask ? node.owner : node;
        if (!owner.attached || !node.ref || owner.scene !== scene) continue;
        const value = node.applied[key];
        if (
          scene.commitPending ||
          owner.flags ||
          value === undefined ||
          node.uncertainFields?.has(key)
        ) {
          delete node.applied[key];
          scene.mark(owner, FIELDS);
          recompute = true;
        } else writes.push({ node, key, value });
      }
      if (writes.length)
        scene.port.batch(() => {
          for (const { node, key, value } of writes) {
            try {
              scene.port.set(node.ref!, key, value);
            } catch (error) {
              delete node.applied[key];
              scene.mark(node instanceof CornerMask ? node.owner : node, FIELDS);
              throw error;
            }
          }
        });
      if (recompute && !scene.commitPending) scene.flush();
    },
    refreshNative() {
      check();
      settleDeferred();
      scene.flush();
    },
    whenCommitted,
    unmount() {
      if (!mounted) return;
      settleDeferred();
      try {
        reconciler.updateContainerSync(null, container, null, null);
        flush();
      } finally {
        mounted = false;
        try {
          scene.fonts.dispose();
        } finally {
          scene.layout.dispose();
        }
      }
    },
    get mounted() {
      return mounted;
    },
  };
}
