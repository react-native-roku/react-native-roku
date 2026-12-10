import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetDevWarnings } from "../react-native/devWarning";
import {
  bindNativeEnvironment,
  NativeModules as platformModules,
} from "../react-native/environment";
import { registeredNativeModules, resetNativeModuleStubs } from "../react-native/nativeModuleStubs";
import { TurboModuleRegistry } from "../react-native/nativeModules";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { DeviceStorage } from "./DeviceServices";
import { registerNativeModule, type RokuPlatform } from "./nativeModuleRegistry";

/** The table by any name, as a library reads it. */
const NativeModules = platformModules as Record<string, unknown>;
const dev = globalThis as { __DEV__?: boolean };
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetDevWarnings();
  resetNativeModuleStubs();
  dev.__DEV__ = true;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  delete dev.__DEV__;
  warn.mockRestore();
});

/** A host's storage over a map, for the sections a test uses. */
function memoryStorage(withKeys = true) {
  const sections = new Map<string, Map<string, string>>();
  const section = (name: string) => {
    if (!sections.has(name)) sections.set(name, new Map());
    return sections.get(name)!;
  };
  const storage: DeviceStorage = {
    ...(withKeys ? { keys: async (name: string) => [...section(name).keys()] } : {}),
    read: async (name, key) => section(name).get(key) ?? null,
    write: async (name, key, value) => {
      if (value === null) section(name).delete(key);
      else section(name).set(key, value);
    },
  };
  return { storage, sections };
}
const bindStorage = (storage: DeviceStorage) =>
  bindNativeEnvironment({
    viewport: { width: 1280, height: 720 },
    services: { storage } as never,
  });

it("leaves lookups of unregistered names exactly as they were", () => {
  // Nothing has registered yet, so the lookup hook is not even installed.
  expect(registeredNativeModules.find).toBeUndefined();
  expect(TurboModuleRegistry.get("RNLibraryNobodyRegistered")).toBeNull();
  expect(warn).not.toHaveBeenCalled();
  const stub = TurboModuleRegistry.getEnforcing("RNLibraryNobodyRegistered") as {
    getConstants(): object;
  };
  expect(stub.getConstants()).toEqual({});
  expect(NativeModules.RNLibraryNobodyRegistered).toBe(stub);
  expect(warn.mock.calls.map((call: unknown[]) => call[0])).toEqual([
    "RNR_NATIVE_MODULE_UNAVAILABLE",
  ]);
});

it("keeps the NativeModules table read-only", () => {
  const table = NativeModules as Record<string, unknown>;
  expect(() => {
    table.RNSomethingNew = {};
  }).toThrow(TypeError);
  expect(() => {
    table.RNVectorIcons = {};
  }).toThrow(TypeError);
  expect(() => {
    delete table.RNVectorIcons;
  }).toThrow(TypeError);
  expect(Object.keys(NativeModules)).toContain("RNVectorIcons");
});

it("returns a registered module from get, getEnforcing and NativeModules, building it once on first lookup", () => {
  const module = { ping: () => "pong" };
  const factory = vi.fn((_platform: RokuPlatform) => module);
  registerNativeModule("RNRegisteredOnce", factory);
  expect(factory).not.toHaveBeenCalled();
  expect(TurboModuleRegistry.get("RNRegisteredOnce")).toBe(module);
  expect(TurboModuleRegistry.getEnforcing("RNRegisteredOnce")).toBe(module);
  expect(NativeModules.RNRegisteredOnce).toBe(module);
  expect(factory).toHaveBeenCalledTimes(1);
  expect(factory.mock.calls[0]![0].storage).toBeTypeOf("function");
  expect(warn).not.toHaveBeenCalled();
  // Other names still behave as before once the hook exists.
  expect(TurboModuleRegistry.get("RNLibraryNobodyRegistered")).toBeNull();
  expect(TurboModuleRegistry.get("RNVectorIcons")).toBe(
    TurboModuleRegistry.getEnforcing("RNVectorIcons"),
  );
});

it("builds a module on the first lookup through any of the three routes", () => {
  for (const [name, lookup] of [
    ["RNFirstByGet", (n: string) => TurboModuleRegistry.get(n)],
    ["RNFirstByEnforcing", (n: string) => TurboModuleRegistry.getEnforcing(n)],
    ["RNFirstByTable", (n: string) => NativeModules[n]],
  ] as const) {
    const module = {};
    const factory = vi.fn(() => module);
    registerNativeModule(name, factory);
    expect(lookup(name)).toBe(module);
    expect(lookup(name)).toBe(module);
    expect(factory).toHaveBeenCalledTimes(1);
  }
});

it("prefers a registered module over the platform's own module of the same name", () => {
  expect(Object.hasOwn(NativeModules, "RNEncryptedStorage")).toBe(true);
  const own = NativeModules.RNEncryptedStorage;
  const supplied = { setItem: () => "library" };
  registerNativeModule("RNEncryptedStorage", () => supplied);
  expect(NativeModules.RNEncryptedStorage).toBe(supplied);
  expect(TurboModuleRegistry.getEnforcing("RNEncryptedStorage")).toBe(supplied);
  expect(TurboModuleRegistry.get("RNEncryptedStorage")).toBe(supplied);
  expect(own).not.toBe(supplied);
});

it("refuses a second registration of a name, even with the same factory", () => {
  const factory = () => ({});
  registerNativeModule("RNRegisteredTwice", factory);
  let failure: unknown;
  try {
    registerNativeModule("RNRegisteredTwice", factory);
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(RokuHostError);
  expect((failure as RokuHostError).code).toBe("C03_NATIVE_REGISTRY");
  expect((failure as Error).message).toContain("RNRegisteredTwice");
});

it("lets a failing factory fail the lookup and tries again at the next one", () => {
  let attempts = 0;
  registerNativeModule("RNFlaky", () => {
    if (++attempts === 1) throw new Error("not ready");
    return { ready: true };
  });
  expect(() => TurboModuleRegistry.get("RNFlaky")).toThrow("not ready");
  expect(TurboModuleRegistry.get("RNFlaky")).toEqual({ ready: true });
});

it("gives platform.storage reads, writes, removals and key lists over the host's storage", async () => {
  const { storage, sections } = memoryStorage();
  let platform!: RokuPlatform;
  registerNativeModule("RNStorageUser", (given) => ((platform = given), {}));
  // The library's module is created while it loads, before any root is mounted.
  TurboModuleRegistry.getEnforcing("RNStorageUser");
  const preferences = platform.storage("preferences");
  await expect(preferences.read("a")).rejects.toMatchObject({ code: "C01_ENVIRONMENT" });
  await expect(preferences.keys()).rejects.toMatchObject({ code: "C01_ENVIRONMENT" });
  const unbind = bindStorage(storage);
  try {
    await expect(preferences.read("a")).resolves.toBeNull();
    await preferences.write("a", "1");
    await preferences.write("b", "2");
    await platform.storage("other").write("a", "elsewhere");
    await expect(preferences.read("a")).resolves.toBe("1");
    await expect(preferences.keys()).resolves.toEqual(["a", "b"]);
    await preferences.write("a", null);
    await expect(preferences.read("a")).resolves.toBeNull();
    await expect(preferences.keys()).resolves.toEqual(["b"]);
    expect(sections.get("other")!.get("a")).toBe("elsewhere");
  } finally {
    unbind();
  }
});

it("lists keys through the synchronous registry port, and rejects when the host cannot list", async () => {
  let platform!: RokuPlatform;
  registerNativeModule("RNStorageKeys", (given) => ((platform = given), {}));
  TurboModuleRegistry.get("RNStorageKeys");
  const sync: DeviceStorage = {
    read: async () => null,
    write: async () => {},
    sync: { keys: (section) => [`${section}:x`], read: () => null, write: async () => {} },
  };
  let unbind = bindStorage(sync);
  try {
    await expect(platform.storage("s").keys()).resolves.toEqual(["s:x"]);
  } finally {
    unbind();
  }
  unbind = bindStorage(memoryStorage(false).storage);
  try {
    await expect(platform.storage("s").keys()).rejects.toMatchObject({
      code: "C21_STORAGE_HOST",
    });
  } finally {
    unbind();
  }
});
