/**
 * Says once, in the device log, that something an Expo library asked for does
 * nothing on Roku. The library keeps working; this only tells the developer why
 * a call had no effect.
 */
const warned = new Set<string>();

export function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`react-native-roku-expo: ${message}`);
}

/** Test hook: forget which warnings were shown. */
export function resetWarnings(): void {
  warned.clear();
}
