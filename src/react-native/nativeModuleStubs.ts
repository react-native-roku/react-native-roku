import { isNativeProtectionMethod } from "../host/isNativeProtectionMethod";
import { RokuHostError } from "../scene/sceneGraph.types";
import { warnOnce } from "./devWarning";

declare const __DEV__: boolean;

// Only reviewed import-time shims are exposed. Unknown native operations must fail.
const emptyConstants = Object.freeze({});
const asyncMethod = /(?:Async|^(?:request|fetch|authenticate|prompt)(?:[A-Z].*)?)$/;
const constantName = /^[A-Z][A-Z0-9_]*$/;
const probes = new Set(["then", "toJSON", "default", "constructor", "prototype", "length", "name"]);
// React checks this tag on arbitrary objects, including NativeModules and
// individual stubs. It is never a native module name or a callable method.
RNR_DIRECT: probes.add("$$typeof");
const quietListenerMethods = new Set(["addListener", "removeListeners"]);
const stubs = new Map<string, object>();
/**
 * Answers for modules whose library reads a result the moment it loads or
 * awaits one of their methods (react-native-sound builds its directory
 * constants from `getDirectories()`; react-native-bootsplash calls
 * `hide(fade).then(...)`; `@react-native-clipboard/clipboard` awaits
 * `getString()`). The answer is what the library gets on a platform without the
 * feature: an empty clipboard, a splash screen that is already gone. A neutral
 * value of the right shape lets the library load; the module's own methods
 * throw for unsupported operations, and the first call says so once in development.
 */
const resolved = (value: unknown) => () => Promise.resolve(value);
const loadTimeResults: Record<string, Record<string, () => unknown>> = {
  RNSound: {
    getDirectories: () => ({
      MainBundlePath: "",
      NSDocumentDirectory: "",
      NSLibraryDirectory: "",
      NSCachesDirectory: "",
    }),
  },
  // @react-native-clipboard/clipboard: the clipboard is empty and writes fail.
  RNCClipboard: {
    getString: resolved(""),
    getStrings: () => Promise.resolve([]),
    getImagePNG: resolved(""),
    getImageJPG: resolved(""),
    getImage: resolved(""),
    hasString: resolved(false),
    hasImage: resolved(false),
    hasURL: resolved(false),
    hasNumber: resolved(false),
    hasWebURL: resolved(false),
    setListener: () => undefined,
  },
  // react-native-bootsplash: no native splash is showing.
  RNBootSplash: { hide: resolved(undefined), isVisible: () => false },
};
/** Constants a library destructures when it loads, for the same modules. */
const knownConstants: Record<string, object> = {
  RNBootSplash: Object.freeze({ darkModeEnabled: false }),
};

export function reviewedNativeShim(name: string) {
  return Object.hasOwn(loadTimeResults, name) ? nativeModuleStub(name) : undefined;
}

/** Whether a method name is treated as returning a promise. */
export const isAsyncMethodName = (name: string): boolean => asyncMethod.test(name);

export function nativeModuleStub(name: string): object {
  let stub = stubs.get(name);
  if (stub) return stub;
  const moduleResults = Object.hasOwn(loadTimeResults, name) ? loadTimeResults[name] : undefined;
  const moduleConstants = Object.hasOwn(knownConstants, name)
    ? knownConstants[name]
    : emptyConstants;
  const methods = new Map<string, (...args: unknown[]) => unknown>();
  const method = (property: string) => {
    let made = methods.get(property);
    if (made) return made;
    const result =
      moduleResults && Object.hasOwn(moduleResults, property) ? moduleResults[property] : undefined;
    const returnsPromise = isAsyncMethodName(property);
    const needsProtection = isNativeProtectionMethod(property);
    made = (): unknown => {
      if (needsProtection) {
        const error = new RokuHostError(
          "C03_NATIVE_PROTECTION",
          `${name}.${property}() needs native protection that is unavailable on Roku`,
        );
        if (returnsPromise) return Promise.reject(error);
        throw error;
      }
      if (result) return result();
      if (quietListenerMethods.has(property)) return undefined;
      const error = new RokuHostError(
        "C03_NATIVE_MODULE",
        name + "." + property + " is unavailable on Roku",
      );
      if (returnsPromise) return Promise.reject(error);
      throw error;
    };
    methods.set(property, made);
    return made;
  };
  stub = new Proxy(Object.create(null) as Record<string, unknown>, {
    get(_target, property) {
      if (typeof property !== "string") return undefined;
      if (property === "getConstants") return () => moduleConstants;
      if (probes.has(property) || property.startsWith("_") || constantName.test(property))
        return undefined;
      return method(property);
    },
    // A stub has no state of its own.
    set: () => false,
    has: () => false,
    ownKeys: () => [],
    getOwnPropertyDescriptor: () => undefined,
  });
  stubs.set(name, stub);
  if (typeof __DEV__ !== "undefined" && __DEV__) {
    warnOnce("native-module:" + name, "RNR_NATIVE_MODULE_UNAVAILABLE", unavailableMessage(name));
  }
  return stub;
}

const unavailableMessage = (name: string) =>
  name + " is not available on Roku. Only its documented compatibility helpers are active.";

const refuseChange = () => false;
/**
 * A module table whose known entries (Roku's own modules) win, and whose other
 * string names need an explicitly reviewed shim. `known` must hold only real modules. A module
 * an installed library registered is answered before either.
 */
export function withNativeModuleStubs<T extends object>(known: T): T {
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
      // These probes choose the SDK's JavaScript path or select a host-specific
      // implementation. A truthy stub would select the unsupported native path.
      if (
        property === "RNSentry" ||
        property === "RorkSandbox" ||
        property === "MixpanelReactNative"
      )
        return null;
      if (probes.has(property) || property.startsWith("_")) return undefined;
      return reviewedNativeShim(property);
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

/** Test hook: forget the stubs made so far. */
export function resetNativeModuleStubs(): void {
  stubs.clear();
}
