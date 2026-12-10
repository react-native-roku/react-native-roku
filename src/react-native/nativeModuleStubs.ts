import { isNativeProtectionMethod } from "../host/isNativeProtectionMethod";
import { RokuHostError } from "../scene/sceneGraph.types";
import { warnOnce } from "./devWarning";

declare const __DEV__: boolean;

/**
 * Warning stubs for native modules Roku does not have. A React Native library
 * that asks for its Android or iOS module at import time (for example
 * `TurboModuleRegistry.getEnforcing("RNFoo")`) must still load, so the module
 * comes back as an object whose methods do nothing, warn once in development,
 * and give back the neutral result:
 *
 * - `getConstants()` returns `{}`.
 * - `addListener` / `removeListeners` (the NativeEventEmitter protocol) are
 *   silent no-ops.
 * - A method that is conventionally asynchronous returns a promise resolved
 *   with `undefined`. That is deliberately narrow: a name ending in `Async`
 *   (the Expo convention) or starting with `request`, `fetch`, `authenticate`
 *   or `prompt` followed by a capital letter or nothing. Every other method
 *   returns `undefined`.
 * - Protection methods reject (asynchronous) or throw (synchronous).
 * - Names written in CAPITAL_LETTERS are constants and read as `undefined`.
 * - Symbols, `then` and the usual interop probes (`default`, `__esModule`,
 *   `toJSON`, names starting with `_`) read as `undefined`, so a stub is never
 *   mistaken for a promise, an ES module or serialisable data.
 */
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
 * still do nothing, and the first call says so once in development.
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
  // @react-native-clipboard/clipboard: the clipboard is empty and setting it does nothing.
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
    setImage: resolved(undefined),
  },
  // react-native-bootsplash: no native splash is showing.
  RNBootSplash: { hide: resolved(undefined), isVisible: () => false },
};
/** Constants a library destructures when it loads, for the same modules. */
const knownConstants: Record<string, object> = {
  RNBootSplash: Object.freeze({ darkModeEnabled: false }),
};

// Only development-guarded calls use these, so a production bundle drops the text.
const callMessage = (name: string, method: string) =>
  `${name}.${method}() does nothing on Roku: the native module ${name} is not available, so the feature that uses it is unavailable.`;
/**
 * The library each built-in native module serves: the first package of its entry in
 * build/builtInNativeModules.mjs. The build registers the module when that library is
 * installed (see docs/library-support.md), so a stub for one of these names means the
 * library is not installed in this build.
 */
const builtInLibraries: Readonly<Record<string, string>> = {
  AmplitudeReactNative: "@amplitude/analytics-react-native",
  AmplitudeReactNativeConnectivity: "@amplitude/analytics-react-native",
  AnalyticsReactNative: "@segment/analytics-react-native",
  RNEncryptedStorage: "react-native-encrypted-storage",
  RNFSManager: "react-native-fs",
  RNKeychainManager: "react-native-keychain",
  RNPurchases: "react-native-purchases",
  RNVectorIcons: "react-native-vector-icons",
  Sovran: "@segment/sovran-react-native",
  TrackPlayerModule: "react-native-track-player",
};
const unavailableMessage = (name: string) =>
  Object.hasOwn(builtInLibraries, name)
    ? `The native module ${name} is part of react-native-roku's support for ${builtInLibraries[name]} and is included when that package is installed. It is not in this build, so the feature that uses it is unavailable and its methods do nothing.`
    : `The native module "${name}" is not available on Roku, so the feature that uses it is unavailable and its methods do nothing. To give Roku a real version, map the library to a file in roku.config.json "modules", or use a .roku.tsx file next to the importing file.`;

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
      // The literal __DEV__ test lets a production bundle drop the message.
      if (typeof __DEV__ !== "undefined" && __DEV__ && !quietListenerMethods.has(property))
        warnOnce(
          `native-module-call:${name}`,
          "RNR_NATIVE_MODULE_CALL",
          callMessage(name, property),
        );
      return result ? result() : returnsPromise ? Promise.resolve(undefined) : undefined;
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
    set: () => true,
    has: () => false,
    ownKeys: () => [],
    getOwnPropertyDescriptor: () => undefined,
  });
  stubs.set(name, stub);
  if (typeof __DEV__ !== "undefined" && __DEV__)
    warnOnce(`native-module:${name}`, "RNR_NATIVE_MODULE_UNAVAILABLE", unavailableMessage(name));
  return stub;
}

const refuseChange = () => false;
/**
 * A module table whose known entries (Roku's own modules) win, and whose other
 * string names come back as stubs. `known` must hold only real modules. A module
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
      return nativeModuleStub(property);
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
