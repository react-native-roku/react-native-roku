import { findNodeHandle, viewForNativeTag } from "../nativeViewHandle";

export function findHostInstance_DEPRECATED(ref: unknown) {
  const tag = findNodeHandle(ref);
  return tag === null ? null : (viewForNativeTag(tag) ?? null);
}

export default { findHostInstance_DEPRECATED };
