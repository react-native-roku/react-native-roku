/**
 * Says once, in the device log, that something the library asked for does
 * nothing on Roku, or was given a value Roku could not use. The library keeps
 * working; this only tells the developer why a prop had no effect.
 */
const warned = new Set<string>();

export function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`react-native-safe-area-context on Roku: ${message}`);
}

/** Test hook: forget which warnings were shown. */
export function resetWarnings(): void {
  warned.clear();
}
