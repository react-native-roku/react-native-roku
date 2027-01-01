import type { ReactNode } from "react";
import type { LayoutRect } from "../layout/flexLayout";
import type { NativePlacement } from "../react-native/nativeHostContext";
import type { NativeRootOptions } from "../react-native/nativeRoot.types";
import type { SceneHandle, SceneTreeElement } from "../renderer/sceneElements";
import type { SceneFields, SceneGraphPort, SceneValue } from "../scene/sceneGraph.types";

export type { SceneElementProps, SceneHandle, SceneTreeElement } from "../renderer/sceneElements";

export interface NativeCommitRoot {
  portal(element: ReactNode, key: string): ReactNode;
  render(element: ReactNode): void;
  runSync(work: () => void): void;
  flush(): void;
  refreshNative(): void;
  /** Wait until native writes and layout publication for the current commit settle. */
  whenCommitted(): Promise<void>;
  unmount(): void;
  readonly mounted: boolean;
}

/** What the native root and `NativeInput` use beyond the public `SceneRoot`. */
export interface NativeReconcilerRoot extends NativeCommitRoot {
  /**
   * Run event handlers whose React updates render afterwards, from a microtask
   * queued once they have run, so the native writes the handlers make commit
   * as a transaction before the render writes anything (see queueDeferredFlush).
   * `after` runs once that render has finished. Inside a synchronous batch it is
   * the same as running the work and then `after`. Any other entry to the root
   * renders the waiting updates first, so nothing is reordered.
   */
  runDeferred(work: () => void, after?: () => void): void;
  /** Restore coordinates the native focus router may have written behind React's back. */
  restoreScrollFields(
    fields: readonly (readonly [SceneTreeElement, "translation" | "maskOffset"])[],
  ): void;
  /** Render updates that deferred handlers are waiting to render, if any. */
  settleDeferred(): void;
}

export type FocusPresentationWrite = {
  readonly node: SceneTreeElement;
  readonly fields: Readonly<
    | { color: string }
    | { visible: boolean }
    | { text: string; numLines: number; height?: number }
    | {
        opacity?: number;
        visible?: boolean;
        translation?: readonly number[];
        maskOffset?: readonly number[];
        scale?: readonly number[];
        rotation?: number;
        scaleRotateCenter?: readonly number[];
      }
  >;
};
export type SceneFieldWrite = {
  readonly node: SceneTreeElement;
  readonly fields: Readonly<Record<string, SceneValue>>;
};
export type CreateNativeRoot = (
  port: SceneGraphPort,
  options: NativeRootOptions,
) => NativeCommitRoot;

/** The placement registry can answer lazily. Iteration has placement order. */
export interface PlacementRegistry extends Iterable<readonly [string, NativePlacement]> {
  get(id: string): NativePlacement | undefined;
  has(id: string): boolean;
}

/** Internal read-only geometry on Direct elements used by focus and scroll. */
export interface GeometryElement extends SceneTreeElement {
  /** Solved box and native translation before applying the scroll offset. */
  readonly rect?: LayoutRect;
  readonly baseTranslation?: readonly number[];
  /** Scroll planning must follow the last publication. A pending reparent
   * can already have changed the element's live parent. */
  readonly publishedPlacement?: {
    readonly parent?: GeometryElement;
    readonly world?: import("../layout/affine").Affine;
    readonly scrollX?: number;
    readonly scrollY?: number;
  };
}

/** Geometry from the last issued native commit. Keep the snapshot identity until
 * geometry changes so readers can memoize derived answers against it. */
export interface CommittedGeometry {
  readonly fields: Pick<ReadonlyMap<SceneTreeElement, SceneFields>, "get">;
  /** Present when the engine can reproduce committed geometry for early writes. */
  readonly retained?: unknown;
  /** Physical masks whose offsets are relative to a mask above this scroll layer. */
  readonly relativeMasks?: (layer: SceneTreeElement) => readonly SceneTreeElement[];
}

export interface PlacementSource<Geometry extends CommittedGeometry = CommittedGeometry> {
  readonly placements: PlacementRegistry;
  readonly placedTags: Pick<ReadonlyMap<number, string>, "get">;
  readonly walk?: Geometry;
}

/** Placements about to be written while the previous focused node still exists. */
export interface FocusHandover {
  readonly placements: Pick<PlacementRegistry, "get">;
  readonly removedIds: ReadonlySet<string>;
}

export interface RootLifetime {
  retired: boolean;
  publication: number;
}

/** Approved writes ahead of React. Declined writes leave the scene untouched.
 * Successful writes update applied fields so the confirming commit can diff them. */
export interface NativeFieldWriter {
  canSubmitFocusPresentation(): boolean;
  /** Write presentation fields and request focus in the same native batch. */
  trySubmitFocusPresentation(
    target: SceneTreeElement,
    writes: readonly FocusPresentationWrite[],
    holdRollback?: () => boolean,
  ): boolean;
  trySubmitSceneFields(writes: readonly SceneFieldWrite[]): boolean;
  forgetAppliedFields(handle: SceneHandle, fields: string[]): void;
  tryUpdateCommittedOpacity(handle: SceneHandle, value: number): boolean;
  restoreScrollFields: NativeReconcilerRoot["restoreScrollFields"];
}

export interface SceneRootOptions {
  /** Opt into React's development StrictMode effect/ref replay at the root. */
  strictMode?: boolean;
  prepareFields?(
    tree: readonly SceneTreeElement[],
    reactCommit?: boolean,
  ):
    | ReadonlyMap<SceneTreeElement, SceneFields>
    | Promise<ReadonlyMap<SceneTreeElement, SceneFields>>;
  /** Layout owns line fields; the reconciler owns their native lifetime. */
  inlineTextLines?(node: SceneTreeElement): readonly SceneFields[];
  afterCommit?(tree: readonly SceneTreeElement[]): void;
  /**
   * Called inside the native batch of a commit, once everything it creates and writes is in
   * place and before what it removes is: the place to give focus to a control that is
   * replacing one that is about to go, so that focus is never between the two.
   */
  handover?(tree: readonly SceneTreeElement[]): void;
  /** A React commit changed nothing in the tree, so there was nothing to write. */
  afterIdleCommit?(): void;
}
