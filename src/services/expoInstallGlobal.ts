/**
 * `expo/internal/install-global`: Expo's packages define a global (`localStorage`,
 * `URL`, ...) from a getter that runs on first use.
 */
export function installGlobal<T>(name: string, getValue: () => T): void {
  const target = globalThis as Record<string, unknown>;
  const existing = Object.getOwnPropertyDescriptor(target, name);
  if (existing && existing.configurable === false) return;
  Object.defineProperty(target, name, {
    configurable: true,
    enumerable: false,
    get() {
      const value = getValue();
      Object.defineProperty(target, name, {
        value,
        configurable: true,
        writable: true,
        enumerable: false,
      });
      return value;
    },
    set(value: T) {
      Object.defineProperty(target, name, {
        value,
        configurable: true,
        writable: true,
        enumerable: false,
      });
    },
  });
}
