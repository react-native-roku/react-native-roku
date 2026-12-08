// A lab build observes the state delivered by react-tv-space-navigation to its
// render prop. Inactive roots can retain a selected tab or poster.
const active = new Map<symbol, string>();
const listeners = new Set<() => void>();

export function trackActiveSpatialControl(id: string) {
  const owner = Symbol();
  active.set(owner, id);
  for (const listener of listeners) listener();
  return () => {
    active.delete(owner);
    for (const listener of listeners) listener();
  };
}
export function activeSpatialIDs(): ReadonlySet<string> {
  return new Set(active.values());
}
export function subscribeSpatialFocus(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
