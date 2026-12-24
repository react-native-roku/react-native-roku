// Roku has no Fabric shadow nodes. Preserve an existing React Native handle
// for callers probing a public instance, without inventing one on a Roku view.
export function getInternalInstanceHandleFromPublicInstance(ref: unknown): unknown {
  const instance = ref as {
    _internalInstanceHandle?: unknown;
    __internalInstanceHandle?: unknown;
  } | null;
  return instance?._internalInstanceHandle ?? instance?.__internalInstanceHandle;
}
