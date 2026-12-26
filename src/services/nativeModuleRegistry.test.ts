import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetDevWarnings } from "../react-native/devWarning";
import {
  bindNativeEnvironment,
  NativeModules as platformModules,
} from "../react-native/environment";
import { registeredNativeModules } from "../react-native/nativeModuleTable";
import { TurboModuleRegistry } from "../react-native/nativeModules";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { DeviceStorage } from "./DeviceServices";
import { RegistryStorage } from "./RegistryStorage";
import { registerNativeModule, type RokuPlatform } from "./nativeModuleRegistry";

/** The table by any name, as a library reads it. */
const NativeModules = platformModules as Record<string, unknown>;
const dev = globalThis as { __DEV__?: boolean };
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetDevWarnings();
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
  expect(NativeModules.RNLibraryNobodyRegistered).toBeUndefined();
  expect(() => TurboModuleRegistry.getEnforcing("RNLibraryNobodyRegistered")).toThrow(
    "could not be found",
  );
  expect(warn).not.toHaveBeenCalled();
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
  expect(Object.keys(NativeModules)).toContain("RokuCapabilities");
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
  // The built-in modules are registered by the build, not held in the table.
  expect(TurboModuleRegistry.get("RNVectorIcons")).toBeNull();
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
  expect(Object.hasOwn(NativeModules, "RokuCapabilities")).toBe(true);
  const supplied = { probe: () => "library" };
  registerNativeModule("RokuCapabilities", () => supplied);
  expect(NativeModules.RokuCapabilities).toBe(supplied);
  expect(TurboModuleRegistry.getEnforcing("RokuCapabilities")).toBe(supplied);
  expect(TurboModuleRegistry.get("RokuCapabilities")).toBe(supplied);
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
  expect(preferences.sync).toBeUndefined();
  await expect(preferences.read("a")).rejects.toMatchObject({ code: "C01_ENVIRONMENT" });
  await expect(preferences.keys()).rejects.toMatchObject({ code: "C01_ENVIRONMENT" });
  const unbind = bindStorage(storage);
  try {
    expect(preferences.sync).toBeUndefined();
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

it("shares sections and separates immediate write refusal from flush failure", async () => {
  let platform!: RokuPlatform;
  registerNativeModule("RNSyncStorage", (given) => ((platform = given), {}));
  TurboModuleRegistry.getEnforcing("RNSyncStorage");
  const preferences = platform.storage("preferences");
  const sections = new Map<string, Map<string, string>>();
  const flush = vi.fn(async () => true);
  const unbind = bindStorage(
    new RegistryStorage({
      create(name) {
        if (!sections.has(name)) sections.set(name, new Map());
        const values = sections.get(name)!;
        return {
          exists: (key) => values.has(key),
          read: (key) => values.get(key) ?? null,
          getKeyList: () => [...values.keys()],
          delete: (key) => values.delete(key),
          write(key, value) {
            if (key === "refused") return false;
            values.set(key, value);
            return true;
          },
        };
      },
      flush,
    }),
  );
  try {
    const sync = preferences.sync!;
    expect(platform.storage("secure").sync).toBeUndefined();
    expect(sync.read("name")).toBeNull();
    const durable = sync.write("name", "first");
    expect(sync.read("name")).toBe("first");
    expect(flush).not.toHaveBeenCalled();
    await durable;
    expect(flush).toHaveBeenCalledTimes(1);
    expect(await preferences.read("name")).toBe("first");
    await preferences.write("name", "second");
    expect(sync.read("name")).toBe("second");
    expect(sync.keys()).toEqual(["name"]);
    expect(sections.get("react-native-roku-preferences")?.get("name")).toBe("second");
    expect(platform.storage("other").sync!.read("name")).toBeNull();
    await sync.write("name", null);
    expect(await preferences.keys()).toEqual([]);
    expect(() => sync.write("refused", "value")).toThrow("C21_STORAGE_WRITE");
    expect(sync.keys()).toEqual([]);

    flush.mockClear();
    const replaced = sync.write("name", "draft");
    const independent = sync.write("language", "en");
    const latest = sync.write("name", "final");
    expect(sync.read("name")).toBe("final");
    expect(sync.read("language")).toBe("en");
    await expect(Promise.allSettled([replaced, independent, latest])).resolves.toMatchObject([
      { status: "rejected", reason: { code: "C21_STORAGE_FLUSH" } },
      { status: "fulfilled" },
      { status: "fulfilled" },
    ]);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(await preferences.read("name")).toBe("final");
    expect(await preferences.read("language")).toBe("en");

    flush.mockResolvedValueOnce(false);
    const pending = sync.write("name", "pending");
    expect(sync.read("name")).toBe("pending");
    await expect(pending).rejects.toMatchObject({ code: "C21_STORAGE_FLUSH" });
  } finally {
    unbind();
  }
});

it.each(["new", null])("rejects an edit to %s lost to an older rollback", async (edit) => {
  let platform!: RokuPlatform;
  const module = edit === null ? "RNStorageRemoval" : "RNStorageReplacement";
  registerNativeModule(module, (given) => ((platform = given), {}));
  TurboModuleRegistry.getEnforcing(module);
  let buffered: string | null = "old";
  let finish!: (ok: boolean) => void;
  const first = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  const flush = vi.fn(async () => true).mockReturnValueOnce(first);
  const unbind = bindStorage(
    new RegistryStorage({
      create: () => ({
        exists: () => buffered !== null,
        read: () => buffered,
        write: (_key, value) => {
          buffered = value;
          return true;
        },
        delete: () => {
          buffered = null;
          return true;
        },
      }),
      flush,
    }),
  );
  try {
    const section = platform.storage("plain");
    const earlier = section.write("theme", "pending");
    await Promise.resolve();
    expect(flush).toHaveBeenCalledTimes(1);
    const later = section.sync!.write("theme", edit);
    expect(section.sync!.read("theme")).toBe(edit);
    finish(false);
    await expect(earlier).rejects.toMatchObject({ code: "C21_STORAGE_FLUSH" });
    await expect(later).rejects.toMatchObject({ code: "C21_STORAGE_FLUSH" });
    expect(await section.read("theme")).toBe("old");
  } finally {
    finish(false);
    unbind();
  }
});

it("checks durability on the accepting host and sends later calls to the new host", async () => {
  let platform!: RokuPlatform;
  registerNativeModule("RNStorageHandoff", (given) => ((platform = given), {}));
  TurboModuleRegistry.getEnforcing("RNStorageHandoff");
  const mount = () => {
    const { storage, sections } = memoryStorage();
    const sync = {
      keys: (name: string) => [...(sections.get(name)?.keys() ?? [])],
      read: vi.fn((name: string, key: string) => sections.get(name)?.get(key) ?? null),
      write: storage.write,
    };
    return { sync, release: bindStorage({ ...storage, sync }) };
  };
  const section = platform.storage("plain");
  const first = mount();
  const { write, keys } = section.sync!;
  const accepted = write("item", "first");
  first.release();
  const second = mount();
  try {
    expect(keys()).toEqual([]);
    const replacement = write("item", "second");
    expect(keys()).toEqual(["item"]);
    await Promise.all([accepted, replacement]);
    expect(first.sync.read).toHaveBeenCalledExactlyOnceWith("plain", "item");
    expect(second.sync.read).toHaveBeenCalledExactlyOnceWith("plain", "item");
    expect(await section.read("item")).toBe("second");
    const failure = new RokuHostError("C21_STORAGE_RECOVERY", "Read failed after flush");
    second.sync.read.mockImplementationOnce(() => {
      throw failure;
    });
    await expect(write("item", null)).rejects.toBe(failure);
    expect(keys()).toEqual([]);
  } finally {
    second.release();
  }
  expect(() => keys()).toThrow("C21_STORAGE_HOST");
  expect(() => write("item", "late")).toThrow("C21_STORAGE_HOST");
});

it("resolves previously captured synchronous methods against the current host", () => {
  let platform!: RokuPlatform;
  registerNativeModule("RNStorageHosts", (given) => ((platform = given), {}));
  TurboModuleRegistry.getEnforcing("RNStorageHosts");
  const section = platform.storage("plain");
  const mount = (value: string) =>
    bindStorage({
      ...memoryStorage().storage,
      sync: { read: () => value, keys: () => [], write: async () => {} },
    });
  const first = mount("first");
  const read = section.sync!.read;
  try {
    expect(read("key")).toBe("first");
  } finally {
    first();
  }
  expect(section.sync).toBeUndefined();
  expect(() => read("key")).toThrow("C21_STORAGE_HOST");
  const noServices = bindNativeEnvironment({ viewport: { width: 1280, height: 720 } });
  try {
    expect(section.sync).toBeUndefined();
  } finally {
    noServices();
  }
  const second = mount("second");
  try {
    expect(read("key")).toBe("second");
  } finally {
    second();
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
    expect(platform.storage("secure").sync).toBeUndefined();
    await expect(platform.storage("secure").keys()).rejects.toMatchObject({
      code: "C21_STORAGE_HOST",
    });
  } finally {
    unbind();
  }
  unbind = bindStorage({ ...sync, keys: async () => ["host-key"] });
  try {
    await expect(platform.storage("secure").keys()).resolves.toEqual(["host-key"]);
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
