const refuseChange = () => false;
/** Installed factories take precedence over the platform table. */
export function withNativeModules<T extends object>(known: T): T {
  // The table is read-only, but not frozen: a frozen target would force this proxy to
  // answer with the platform's own module, and a library's registered one must win.
  return new Proxy(known, {
    defineProperty: refuseChange,
    deleteProperty: refuseChange,
    get(target, property, receiver) {
      const supplied = typeof property === "string" ? registeredNativeModules.find?.(property) : 0;
      if (supplied) return supplied;
      // A name declared absent reads as undefined, as a module that is not there.
      if (supplied === null) return undefined;
      if (typeof property !== "string" || Reflect.has(target, property))
        return Reflect.get(target, property, receiver);
      return undefined;
    },
  });
}

/**
 * Where a native module that an installed library registered is found. It stays
 * empty, and costs nothing, until `react-native-roku/native` is bundled and
 * installs `find`; a registered module is looked up before Roku's own table. `find` answers
 * null for a name declared absent (`declareNativeModuleAbsent`).
 */
export const registeredNativeModules: { find?(name: string): object | null | undefined } = {};
