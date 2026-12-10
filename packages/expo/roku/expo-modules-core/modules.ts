/**
 * `globalThis.expo.modules`: how the real expo-modules-core finds an Expo native
 * module (`requireNativeModule(name)` reads `globalThis.expo.modules[name]`).
 *
 * A name resolves in this order:
 *
 *   1. A module something registered by name, through react-native's
 *      `TurboModuleRegistry.get` (this package's own modules, or another
 *      companion's). It is handed out as an Expo module: an instance of
 *      `NativeModule`, so `addListener`, `ViewPrototypes` and the other members
 *      the library expects exist. A plain object a companion returns is copied
 *      onto such an instance; an object that already is one is used as it is.
 *   2. A name Expo libraries probe by its absence (`ABSENT_MODULES`): `undefined`.
 *      `requireOptionalNativeModule` then returns `null` and `requireNativeModule`
 *      throws, which is what those libraries are written to handle.
 *   3. Any other name: a stand-in that warns once, naming the module, and
 *      answers every call the way the module does on a platform without the
 *      feature (see `standIn`). The library that required it at import loads,
 *      so the app starts (Rule 1: degrade and warn, never crash).
 *
 * The cost of rule 3 is that `requireOptionalNativeModule("Name")` for a name
 * not in `ABSENT_MODULES` returns the stand-in and not `null`. The test in
 * coverage.test.mjs reads every `requireOptionalNativeModule` name in the installed
 * Expo libraries, so a new probe shows up as a failing test.
 */
import { UnavailabilityError } from "../shared/errors.ts";
import { warnOnce } from "../shared/warn.ts";
import type { NativeModule } from "./classes.ts";

/**
 * Modules that Expo libraries ask for to find out whether they exist.
 * `ExpoGo`, `ExpoUpdates`, `ExpoModulesCoreJSLogger`, `ExpoStatusBar`, `ExpoFontUtils`,
 * `ExpoObserve`, `ExpoDevMenu` and `ExpoAppMetrics` are read with
 * `requireOptionalNativeModule` or a try/catch around `requireNativeModule`;
 * `NativeModulesProxy` is read from `globalThis.expo.modules` at import. The last
 * three are read through react-native's `NativeModules` and are listed in
 * package.json as well, so react-native's own stub does not answer for them.
 * package.json declares each of these as `null`, and coverage.test.mjs keeps the two lists equal.
 */
export const ABSENT_MODULES: readonly string[] = [
  "ExpoGo",
  "ExpoUpdates",
  "ExpoModulesCoreJSLogger",
  "ExpoStatusBar",
  "ExpoFontUtils",
  "ExpoObserve",
  "ExpoDevMenu",
  "ExpoAppMetrics",
  "NativeModulesProxy",
  "NativeUnimoduleProxy",
  "EXDevLauncher",
  "ExponentKernel",
];

/** Reads that are never a module name (promise, serializer and interop probes). */
const probes = new Set(["then", "toJSON", "default", "constructor", "prototype", "length", "name"]);

const protectionAction =
  /authenticat|attest|biometric|passkey|encrypt|decrypt|verif(?:y|ication)|credential|integrity|(?:ssl|tls|certificate|publicKey)Pin/i;
const protectionVerb = /^(?:pin|sign|unlock)(?:$|[A-Z_])/;
const statusOrCleanup =
  /^(?:is|has|can|supports|cancel|stop|clear|remove|delete|reset|signIn|signOut)(?:$|[A-Z_])|^add(?:[A-Z_].*)?Listeners?(?:Async)?$/;

/** A missing module must refuse calls that ask it to enforce or verify protection. */
function isProtectionMethod(name: string): boolean {
  return !statusOrCleanup.test(name) && (protectionVerb.test(name) || protectionAction.test(name));
}

const denied = () => ({ status: "denied", granted: false, canAskAgain: false, expires: "never" });

/**
 * What a method of a module nobody supports answers:
 *
 * - a protection method (authenticate, encrypt, verify, sign...) rejects with
 *   `ERR_UNAVAILABLE` when its name ends in `Async`, and throws otherwise,
 *   because an app would act on a made-up success;
 * - permission methods resolve denied; `is...Async`, `has...Async` and
 *   `supports...Async` resolve `false`;
 * - any other `...Async` method resolves `undefined`; any other method returns `undefined`.
 */
function standInMethod(module: string, property: string): () => unknown {
  return () => {
    if (isProtectionMethod(property)) {
      const error = new UnavailabilityError(module, property);
      if (property.endsWith("Async")) return Promise.reject(error);
      throw error;
    }
    if (/Permissions?Async$/.test(property)) return Promise.resolve(denied());
    if (/^(?:is|has|supports)[A-Z]\w*Async$/.test(property)) return Promise.resolve(false);
    return /Async$/.test(property) ? Promise.resolve(undefined) : undefined;
  };
}

/** A module nobody supports on Roku: a warning on creation, then the answers of `standInMethod`. */
export function standIn(name: string, NativeModuleClass: typeof NativeModule): object {
  warnOnce(
    `stand-in:${name}`,
    `The Expo native module "${name}" has no Roku support installed, so the library that uses it loads but its calls do nothing. Install a react-native-roku companion that supplies "${name}", or give Roku its own version of that library.`,
  );
  const target = new NativeModuleClass();
  Object.defineProperty(target, "__expo_module_name__", {
    value: name,
    enumerable: false,
    writable: true,
    configurable: true,
  });
  const methods = new Map<string, () => unknown>();
  return new Proxy(target, {
    get(self, property) {
      if (typeof property !== "string" || Reflect.has(self, property)) {
        const value: unknown = Reflect.get(self, property, self);
        // Methods run on the module itself: its listener table is not reachable through the proxy.
        return typeof value === "function" && !Object.hasOwn(self, property)
          ? value.bind(self)
          : value;
      }
      // Capitalised names are constants and classes; an unlisted one is absent.
      if (probes.has(property) || property.startsWith("_") || !/^[a-z]/.test(property))
        return undefined;
      let method = methods.get(property);
      if (!method) methods.set(property, (method = standInMethod(name, property)));
      return method;
    },
  });
}

/** An Expo module for what a companion returned: an instance of `NativeModule` with its members. */
export function asExpoModule(
  name: string,
  value: object,
  NativeModuleClass: typeof NativeModule,
): object {
  let module: object;
  if (value instanceof NativeModuleClass) module = value;
  else {
    module = new NativeModuleClass();
    // Own members first (getters stay getters, constants stay enumerable) ...
    Object.defineProperties(module, Object.getOwnPropertyDescriptors(value));
    // ... then the methods of a class instance, bound to the object they came from.
    for (
      let proto = Object.getPrototypeOf(value) as object | null;
      proto && proto !== Object.prototype;
      proto = Object.getPrototypeOf(proto) as object | null
    ) {
      for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(proto))) {
        if (key === "constructor" || Object.hasOwn(module, key)) continue;
        const method: unknown = descriptor.value;
        if (typeof method === "function")
          Object.defineProperty(module, key, {
            value: method.bind(value),
            enumerable: false,
            writable: true,
            configurable: true,
          });
      }
    }
  }
  if (!(module as { __expo_module_name__?: string }).__expo_module_name__)
    Object.defineProperty(module, "__expo_module_name__", {
      value: name,
      enumerable: false,
      writable: true,
      configurable: true,
    });
  return module;
}

export interface ModulesOptions {
  /** The by-name registry (`TurboModuleRegistry.get`): the module, or null/undefined when nobody registered it. */
  lookup(name: string): object | null | undefined;
  NativeModule: typeof NativeModule;
}

/** The object installed as `globalThis.expo.modules`. */
export function createModules(options: ModulesOptions): Record<string, unknown> {
  const { lookup, NativeModule: NativeModuleClass } = options;
  const modules = new Map<string, unknown>();

  function resolve(name: string): unknown {
    if (modules.has(name)) return modules.get(name);
    if (ABSENT_MODULES.includes(name)) return undefined;
    let found: unknown;
    try {
      const supplied = lookup(name);
      found = supplied
        ? asExpoModule(name, supplied, NativeModuleClass)
        : standIn(name, NativeModuleClass);
    } catch (error) {
      // A companion whose module could not start must not stop the app from starting.
      warnOnce(
        `start:${name}`,
        `The Roku code for the Expo native module "${name}" failed to start (${error instanceof Error ? error.message : String(error)}), so its calls do nothing.`,
      );
      found = standIn(name, NativeModuleClass);
    }
    modules.set(name, found);
    return found;
  }

  return new Proxy(Object.create(null) as Record<string, unknown>, {
    get(_target, name) {
      if (typeof name !== "string" || probes.has(name) || name.startsWith("__")) return undefined;
      return resolve(name);
    },
    // registerWebModule and tests write modules in.
    set(_target, name, value) {
      if (typeof name === "string") modules.set(name, value);
      return true;
    },
    has: (_target, name) => typeof name === "string" && resolve(name) !== undefined,
    deleteProperty(_target, name) {
      return typeof name === "string" && modules.delete(name);
    },
    ownKeys: () => [...modules.keys()],
    getOwnPropertyDescriptor: (_target, name) =>
      typeof name === "string" && modules.has(name)
        ? { value: modules.get(name), enumerable: true, configurable: true, writable: true }
        : undefined,
  });
}
