/**
 * Says once, in the device log, that something the library asked for does
 * nothing on Roku. The library keeps working; this only tells the developer why
 * a prop or command had no effect.
 */
const warned = new Set<string>();

export function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`react-native-video on Roku: ${message}`);
}

/** Test hook: forget which warnings were shown. */
export function resetWarnings(): void {
  warned.clear();
}
