/** `react-native/Libraries/Utilities/PolyfillFunctions`: define a global from a lazy getter. */
export function polyfillObjectProperty<T>(object: object, name: string, getValue: () => T): void {
  const descriptor = Object.getOwnPropertyDescriptor(object, name);
  if (descriptor && descriptor.configurable === false) return;
  Object.defineProperty(object, name, {
    configurable: true,
    enumerable: descriptor ? descriptor.enumerable !== false : true,
    get() {
      const value = getValue();
      Object.defineProperty(object, name, { value, configurable: true, writable: true });
      return value;
    },
    set(value: T) {
      Object.defineProperty(object, name, { value, configurable: true, writable: true });
    },
  });
}
export function polyfillGlobal<T>(name: string, getValue: () => T): void {
  polyfillObjectProperty(globalThis, name, getValue);
}
