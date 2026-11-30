declare const __DEV__: boolean;

const warned = new Set<string>();

/**
 * One development-mode warning per `key`, silent in production. Used where a
 * React Native app does something Roku cannot do and rnr degrades instead of
 * crashing (owner's Rule 1). The code is the first console argument, as in the
 * other RNR_ warnings.
 */
export function warnOnce(key: string, code: string, message: string): void {
  if (typeof __DEV__ === "undefined" || !__DEV__) return;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(code, message);
}

/** Test hook: forget which warnings were already shown. */
export function resetDevWarnings(): void {
  warned.clear();
}
