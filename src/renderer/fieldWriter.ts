import type {
  FocusPresentationWrite,
  NativeCommitRoot,
  NativeFieldWriter,
  SceneFieldWrite,
} from "../direct/engine.types";
import type { SceneHandle, SceneTreeElement } from "./sceneElements";

export const fieldWriters = new WeakMap<NativeCommitRoot, NativeFieldWriter>();

/** True when a presentation would not be declined for the root's own state: no
 * unfinished commit and no earlier presentation waiting for React. Callers check
 * it before doing any work to plan one. */
export function canSubmitFocusPresentation(root: NativeCommitRoot): boolean {
  return fieldWriters.get(root)?.canSubmitFocusPresentation() ?? false;
}

/** Submit layout-owner-approved fields without synthesizing a focus observation. */
export function trySubmitFocusPresentation(
  root: NativeCommitRoot,
  target: SceneTreeElement,
  writes: readonly FocusPresentationWrite[],
  holdRollback?: () => boolean,
): boolean {
  return fieldWriters.get(root)?.trySubmitFocusPresentation(target, writes, holdRollback) ?? false;
}

/**
 * Write layout-owner-approved fields of committed nodes in one native batch,
 * ahead of the React commit that owns them. Joins the presentation that is
 * waiting for React, if any. Declines (writing nothing) while a commit is
 * unfinished or a node is not realized. Writing nothing because every field
 * already has its value also succeeds.
 */
export function trySubmitSceneFields(
  root: NativeCommitRoot,
  writes: readonly SceneFieldWrite[],
): boolean {
  return fieldWriters.get(root)?.trySubmitSceneFields(writes) ?? false;
}

/**
 * The render thread wrote these fields of a node behind the renderer's back:
 * stop treating them as applied, so the next write or commit asserts them again
 * instead of finding them equal to what it believes is there.
 */
export function forgetAppliedFields(
  root: NativeCommitRoot,
  handle: SceneHandle,
  fields: string[],
): void {
  fieldWriters.get(root)?.forgetAppliedFields(handle, fields);
}

/** Internal native-host bridge. Decline unless the entire native commit is stable. */
export function tryUpdateCommittedOpacity(
  root: NativeCommitRoot,
  handle: SceneHandle,
  value: number,
): boolean {
  return fieldWriters.get(root)?.tryUpdateCommittedOpacity(handle, value) ?? false;
}

export function sameFieldValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((value, index) => Object.is(value, b[index]))
  );
}
