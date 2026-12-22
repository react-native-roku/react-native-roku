/** Minimal external state for mounted focus and Back lifetime probes. */
export function screenState(pathname: string) {
  let snapshot = { pathname, key: 0 };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    replace(pathname: string) {
      snapshot = { pathname, key: snapshot.key + 1 };
      for (const listener of [...listeners]) listener();
    },
    dispose() {
      listeners.clear();
    },
  };
}
