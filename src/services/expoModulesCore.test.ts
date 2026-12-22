import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { resetDevWarnings } from "../host/degrade";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 8 }),
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  resetDevWarnings();
  delete (globalThis as { __DEV__?: boolean }).__DEV__;
});

/** Loads the adapter the way an app does, after its native root exists. */
async function load(strictMode = false) {
  vi.resetModules();
  const { createNativeRoot } = await import("../react-native/createNativeRoot");
  const root = createNativeRoot(new RecordingSceneGraph(), {
    strictMode,
    viewport: { width: 640, height: 360 },
    text,
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "11111111-2222-4333-8444-555555555555",
      randomBytes: (length) => new Uint8Array(length),
    },
  });
  const core = await import("./expoModulesCore");
  return { root, core, expo: await import("./expoCore") };
}

describe("expo-modules-core and expo on Roku", () => {
  it("gives the same names from both packages", async () => {
    const { root, core, expo } = await load();
    for (const name of [
      "Platform",
      "NativeModule",
      "CodedError",
      "UnavailabilityError",
      "requireNativeModule",
      "requireOptionalNativeModule",
      "requireNativeView",
      "requireNativeViewManager",
      "EventEmitter",
      "SharedObject",
      "SharedRef",
      "useReleasingSharedObject",
      "useReleasingSharedObjectWithLifecycle",
      "NativeModulesProxy",
      "LegacyEventEmitter",
      "uuid",
      "PermissionStatus",
      "createPermissionHook",
      "registerWebModule",
      "reloadAppAsync",
      "installOnUIRuntime",
      "createSnapshotFriendlyRef",
    ] as const) {
      expect(core[name], name).toBeDefined();
      expect(expo[name], name).toBe(core[name]);
    }
    expect(typeof expo.registerRootComponent).toBe("function");
    root.unmount();
  });

  it("has Expo's errors, Platform and permission status", async () => {
    const { root, core } = await load();
    const coded = new core.CodedError("E_TEST", "went wrong");
    expect(coded).toBeInstanceOf(Error);
    expect(coded.code).toBe("E_TEST");
    expect(coded.message).toBe("went wrong");
    const unavailable = new core.UnavailabilityError("Haptics", "impactAsync");
    expect(unavailable).toBeInstanceOf(core.CodedError);
    expect(unavailable.code).toBe("ERR_UNAVAILABLE");
    expect(unavailable.message).toMatch(/Haptics\.impactAsync is not available on roku/);
    expect(core.Platform.OS).toBe("roku");
    expect(core.Platform.select({ roku: "tv", default: "other" })).toBe("tv");
    expect(core.Platform.select({ native: "native", web: "web" })).toBe("native");
    expect(core.Platform.isDOMAvailable).toBe(false);
    expect(core.Platform.canUseEventListeners).toBe(false);
    expect(core.PermissionStatus.DENIED).toBe("denied");
    root.unmount();
  });

  it("makes version 4 and version 5 UUIDs", async () => {
    const { root, core } = await load();
    expect(core.uuid.v4()).toBe("11111111-2222-4333-8444-555555555555");
    // Published results of Python's uuid.uuid5 for the DNS namespace.
    expect(core.uuid.v5("python.org", core.uuid.namespace.dns)).toBe(
      "886313e1-3b8a-5372-9b90-0c9aee199e5d",
    );
    expect(core.uuid.v5("www.example.com", core.uuid.namespace.dns)).toBe(
      "2ed6657d-e927-568b-95e1-2665a8aea6a2",
    );
    expect(() => core.uuid.v5("x", "not a uuid")).toThrow(/namespace/);
    root.unmount();
  });

  it("emits events, observes the first and last listener, and releases shared objects", async () => {
    const { root, core } = await load();
    const emitter = new core.EventEmitter<{ tick: (n: number) => void }>();
    const observed: string[] = [];
    emitter.startObserving = (name) => void observed.push(`start ${String(name)}`);
    emitter.stopObserving = (name) => void observed.push(`stop ${String(name)}`);
    const seen: number[] = [];
    const first = emitter.addListener("tick", (n) => seen.push(n));
    const second = emitter.addListener("tick", (n) => seen.push(n * 10));
    emitter.emit("tick", 1);
    expect(seen).toEqual([1, 10]);
    expect(emitter.listenerCount("tick")).toBe(2);
    first.remove();
    second.remove();
    expect(observed).toEqual(["start tick", "stop tick"]);
    class Player extends core.SharedObject {}
    expect(new Player()).toBeInstanceOf(core.EventEmitter);
    expect(() => new Player().release()).not.toThrow();
    expect(new core.NativeModule()).toBeInstanceOf(core.EventEmitter);
    root.unmount();
  });

  it.each(["start", "single-stop", "bulk-stop"] as const)(
    "keeps Expo JavaScript events live through a %s observation failure",
    async (phase) => {
      const { root, core } = await load();
      (globalThis as { __DEV__?: boolean }).__DEV__ = true;
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const emitter = new core.EventEmitter<{ tick: (value: number) => void }>();
      let refusing = true;
      const start = vi.fn(() => {
        if (refusing && phase === "start") throw Error("native observation refused");
      });
      const stop = vi.fn(() => {
        if (refusing && phase !== "start") return Promise.reject(Error("native stop rejected"));
      });
      emitter.startObserving = start;
      emitter.stopObserving = stop;
      const listener = vi.fn();
      try {
        const subscription = emitter.addListener("tick", listener);
        emitter.emit("tick", 1);
        if (phase === "bulk-stop") emitter.removeAllListeners("tick");
        else subscription.remove();
        emitter.emit("tick", 2);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(listener).toHaveBeenCalledExactlyOnceWith(1);
        expect(start).toHaveBeenCalledExactlyOnceWith("tick");
        expect(stop).toHaveBeenCalledExactlyOnceWith("tick");
        expect(warn.mock.calls.filter(([code]) => code === "C03_EXPO_EVENT_OBSERVER")).toHaveLength(
          1,
        );
        refusing = false;
        const replacement = emitter.addListener("tick", listener);
        emitter.emit("tick", 3);
        expect(listener).toHaveBeenLastCalledWith(3);
        replacement.remove();
        expect(emitter.listenerCount("tick")).toBe(0);
      } finally {
        root.unmount();
      }
    },
  );

  it.each(["direct", "bulk"] as const)(
    "keeps a replacement Expo observer after %s retirement of an old handle",
    async (kind) => {
      const { root, core } = await load();
      const emitter = new core.EventEmitter<{ tick: (value: number) => void }>();
      const received = vi.fn();
      const sibling = vi.fn();
      const retired = emitter.addListener("tick", received);
      const peer = emitter.addListener("tick", sibling);
      try {
        if (kind === "direct") emitter.removeListener("tick", received);
        else emitter.removeAllListeners("tick");
        const replacement = emitter.addListener("tick", received);
        retired.remove();
        emitter.emit("tick", 9);
        expect(received).toHaveBeenCalledExactlyOnceWith(9);
        expect(sibling).toHaveBeenCalledTimes(kind === "direct" ? 1 : 0);
        replacement.remove();
        peer.remove();
        expect(emitter.listenerCount("tick")).toBe(0);
      } finally {
        root.unmount();
      }
    },
  );

  it("returns nothing for a module the app expects to be absent, and a stub for one it requires", async () => {
    const { root, core } = await load();
    expect(core.requireOptionalNativeModule("ExpoAppleAuthentication")).toBeNull();
    expect(core.requireOptionalNativeModule("Nothing")).toBeNull();
    const stub = core.requireNativeModule("ExpoNeverHeardOfIt");
    expect(core.requireNativeModule("ExpoNeverHeardOfIt")).toBe(stub);
    // One development warning for the module, none for the second call; no throw either way.
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await stub.isAvailableAsync()).toBe(false);
    expect(await stub.getPermissionsAsync()).toEqual({
      status: "denied",
      granted: false,
      canAskAgain: false,
      expires: "never",
    });
    await expect(stub.doSomethingAsync()).rejects.toMatchObject({ code: "ERR_UNAVAILABLE" });
    await expect(stub.setItemAsync("key", "value")).rejects.toMatchObject({
      code: "ERR_UNAVAILABLE",
    });
    expect(() => stub.doSomething()).toThrow();
    expect(stub.SOME_CONSTANT).toBeUndefined();
    expect(stub.then).toBeUndefined();
    expect(stub.addListener("x", () => {}).remove).toBeTypeOf("function");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toBe("C03_NATIVE_MODULE");
    root.unmount();
  });

  it.each(["constructor", "toString", "__proto__"])(
    "uses the missing Expo module fallback for the unregistered name %s",
    async (name) => {
      const { root, core } = await load();
      (globalThis as { __DEV__?: boolean }).__DEV__ = true;
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        expect(core.requireOptionalNativeModule(name)).toBeNull();
        const required = core.requireNativeModule<{ hasFeatureAsync(): Promise<boolean> }>(name);
        expect(required).toBeInstanceOf(core.NativeModule);
        await expect(required.hasFeatureAsync()).resolves.toBe(false);
        expect(core.requireNativeModule(name)).toBe(required);
        expect(warn.mock.calls.filter(([code]) => code === "C03_NATIVE_MODULE")).toHaveLength(1);
      } finally {
        root.unmount();
      }
    },
  );

  it("answers each Expo module the way a platform without the feature does", async () => {
    const { root, core } = await load();
    const need = core.requireNativeModule;
    const denied = { status: "denied", granted: false, canAskAgain: false, expires: "never" };

    // expo-haptics: its package asks for the module as optional, and every call resolves.
    const haptics = core.requireOptionalNativeModule("ExpoHaptics");
    expect(haptics).not.toBeNull();
    await expect(haptics.impactAsync("light")).resolves.toBeUndefined();
    await expect(haptics.notificationAsync("success")).resolves.toBeUndefined();
    await expect(haptics.selectionAsync()).resolves.toBeUndefined();

    const camera = need("ExpoCamera");
    expect(await camera.isAvailableAsync()).toBe(false);
    expect(await camera.getCameraPermissionsAsync()).toEqual(denied);
    expect(await camera.requestMicrophonePermissionsAsync()).toEqual(denied);

    // expo-location: no position is ever invented.
    const location = need("ExpoLocation");
    expect(await location.getForegroundPermissionsAsync()).toEqual(denied);
    expect(await location.hasServicesEnabledAsync()).toBe(false);
    expect(await location.getLastKnownPositionAsync()).toBeNull();
    expect(await location.reverseGeocodeAsync({})).toEqual([]);
    await expect(location.getCurrentPositionAsync({})).rejects.toMatchObject({
      code: "ERR_UNAVAILABLE",
    });
    await expect(location.watchPositionImplAsync(1, {})).rejects.toMatchObject({
      code: "ERR_UNAVAILABLE",
    });

    const orientation = need("ExpoScreenOrientation");
    expect(await orientation.getOrientationAsync()).toBe(3);
    expect(await orientation.supportsOrientationLockAsync(1)).toBe(false);
    await expect(orientation.lockAsync(1)).resolves.toBeUndefined();

    const picker = need("ExponentImagePicker");
    expect(await picker.getMediaLibraryPermissionsAsync()).toEqual(denied);
    expect(await picker.launchImageLibraryAsync({})).toEqual({ canceled: true, assets: null });

    // Authentication never succeeds.
    const local = need("ExpoLocalAuthentication");
    expect(await local.hasHardwareAsync()).toBe(false);
    expect(await local.isEnrolledAsync()).toBe(false);
    expect(await local.supportedAuthenticationTypesAsync()).toEqual([]);
    expect(await local.getEnrolledLevelAsync()).toBe(0);
    expect(await local.authenticateAsync({})).toEqual({ success: false, error: "not_available" });

    const updates = need("ExpoUpdates");
    expect(updates.isEnabled).toBe(false);
    expect(await updates.checkForUpdateAsync()).toMatchObject({ isAvailable: false });

    // expo-notifications: no token, no schedule, an empty list of everything else.
    expect(await need("ExpoNotificationPermissionsModule").getPermissionsAsync()).toEqual(denied);
    await expect(need("ExpoPushTokenManager").getDevicePushTokenAsync()).rejects.toMatchObject({
      code: "ERR_UNAVAILABLE",
    });
    await expect(
      need("ExpoNotificationScheduler").scheduleNotificationAsync({}),
    ).rejects.toMatchObject({
      code: "ERR_UNAVAILABLE",
    });
    expect(await need("ExpoNotificationScheduler").getAllScheduledNotificationsAsync()).toEqual([]);
    expect(await need("ExpoBadgeModule").getBadgeCountAsync()).toBe(0);

    // expo-av.
    expect(await need("ExponentAV").getPermissionsAsync()).toEqual(denied);
    await expect(need("ExponentAV").loadForSound({}, {})).rejects.toMatchObject({
      code: "C31_AUDIO_URI",
    });
    root.unmount();
  });

  it("gives expo-audio real classes with an idle player that never claims to play", async () => {
    const { root, core } = await load();
    const audio = core.requireNativeModule("ExpoAudio");
    const original = audio.AudioPlayer.prototype.replace;
    expect(typeof original).toBe("function");
    // expo-audio patches these prototypes when it loads.
    expect(audio.AudioRecorder.prototype.prepareToRecordAsync).toBeTypeOf("function");
    const player = new audio.AudioPlayer(null, 500, false, 0, true);
    expect(player).toBeInstanceOf(core.SharedObject);
    expect(player.currentStatus).toMatchObject({ isLoaded: false, playing: false, duration: 0 });
    player.play();
    expect(player.playing).toBe(false);
    expect(player.isLoaded).toBe(false);
    expect(player.id).not.toBe(new audio.AudioPlayer(null, 500, false, 0, true).id);
    const recorder = new audio.AudioRecorder({});
    await expect(recorder.prepareToRecordAsync()).rejects.toMatchObject({
      code: "ERR_UNAVAILABLE",
    });
    expect(() => recorder.record()).toThrow(/not available/);
    expect(await audio.getRecordingPermissionsAsync()).toMatchObject({ granted: false });
    await expect(audio.setAudioModeAsync({})).resolves.toBeUndefined();
    root.unmount();
  });

  it("maps expo-file-system's directories, finds nothing, and rejects any write or read of content", async () => {
    const { root, core } = await load();
    try {
      const system = core.requireNativeModule("FileSystem");
      expect(system.bundleDirectory).toBe("pkg:/");
      expect(system.cacheDirectory).toBe("cachefs:/");
      class File extends (system.FileSystemFile as new (...parts: unknown[]) => any) {}
      class Directory extends (system.FileSystemDirectory as new (...parts: unknown[]) => any) {}
      const file = new File(new Directory(system.cacheDirectory), "a", "b.txt");
      expect(file.uri).toBe("cachefs:/a/b.txt");
      expect(file.exists).toBe(false);
      expect(file.info()).toEqual({ exists: false, uri: file.uri });
      const unavailable = {
        code: "ERR_UNAVAILABLE",
        message: expect.stringMatching(/not available/),
      };
      await expect(file.write("data")).rejects.toMatchObject(unavailable);
      await expect(file.text()).rejects.toMatchObject(unavailable);
      expect(() => file.textSync()).toThrow(/not available/);
      expect(() => file.create()).toThrow(/not available/);
      expect(new Directory("tmp:/").list()).toEqual([]);
      expect(() => new Directory("tmp:/").create()).toThrow(/not available/);
      expect(system.info("tmp:/x")).toEqual({ exists: false, uri: "tmp:/x" });
    } finally {
      root.unmount();
    }
  });

  it("opens a limited synchronous SQLite handle and reports unavailable storage", async () => {
    const { root, core } = await load();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const sqlite = core.requireNativeModule("ExpoSQLite");
      sqlite.ensureDatabasePathExistsSync("cachefs:/SQLite/catalog.db");
      const database = new sqlite.NativeDatabase("cachefs:/SQLite/catalog.db", {});
      database.initSync();
      database.execSync("PRAGMA journal_mode = WAL;");
      expect(() => database.execSync("PRAGMA journal_mode = WAL; DELETE FROM catalog")).toThrow(
        /not available/,
      );
      expect(() => database.execSync("SELECT 1")).toThrow(/not available/);
      expect(() => database.execSync("CREATE TABLE catalog(id INTEGER)")).toThrow(/not available/);
      expect(() => new sqlite.NativeStatement()).toThrow(/not available/);
      await expect(database.execAsync("BEGIN")).rejects.toMatchObject({ code: "ERR_UNAVAILABLE" });
      await expect(sqlite.ensureDatabasePathExistsAsync("catalog.db")).rejects.toMatchObject({
        code: "ERR_UNAVAILABLE",
      });
      expect(() => database.serializeSync("main")).toThrow(/not available/);
      await expect(database.serializeAsync("main")).rejects.toMatchObject({
        code: "ERR_UNAVAILABLE",
      });
      expect(() => new sqlite.NativeDatabase(":memory:", {}, new Uint8Array())).toThrow(
        /not available/,
      );
      expect(
        () => new sqlite.NativeDatabase("catalog.db", { libSQLUrl: "http://localhost" }),
      ).toThrow(/not available/);
      database.closeSync();
      expect(() => database.execSync("PRAGMA journal_mode = WAL")).toThrow(/closed/);
      expect(warn.mock.calls.filter(([code]) => code === "RNR_SQLITE_STORAGE_UNAVAILABLE")).toEqual(
        [
          [
            "RNR_SQLITE_STORAGE_UNAVAILABLE",
            expect.stringMatching(/no database changes can be saved/i),
          ],
        ],
      );
    } finally {
      warn.mockRestore();
      root.unmount();
    }
  });

  it("draws a native view's children", async () => {
    const { root, core } = await load();
    const { Text } = await import("../react-native/primitives");
    const Blur = core.requireNativeView("ExpoBlur", "ExpoBlurView");
    expect(core.requireNativeViewManager("ExpoBlur", "ExpoBlurView")).toBe(Blur);
    root.render(createElement(Blur, { intensity: 50 }, createElement(Text, {}, "under blur")));
    await root.whenCommitted();
    root.unmount();
  });

  it("builds permission hooks and releases shared objects with their component", async () => {
    const { root, core } = await load();
    const { Text } = await import("../react-native/primitives");
    const granted = {
      status: core.PermissionStatus.GRANTED,
      granted: true,
      canAskAgain: true,
      expires: "never" as const,
    };
    const calls: string[] = [];
    const usePermission = core.createPermissionHook({
      getMethod: async () => {
        calls.push("get");
        return granted;
      },
      requestMethod: async () => {
        calls.push("request");
        return granted;
      },
    });
    const released: string[] = [];
    class Thing extends core.SharedObject {
      constructor(readonly name: string) {
        super();
      }
      override release() {
        released.push(this.name);
      }
    }
    const statuses: unknown[] = [];
    function Screen({ name }: { name: string }) {
      const [status] = usePermission();
      statuses.push(status);
      core.useReleasingSharedObject(() => new Thing(name), [name]);
      return createElement(Text, {}, "x");
    }
    root.render(createElement(Screen, { name: "a" }));
    await root.whenCommitted();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await root.whenCommitted();
    expect(calls).toEqual(["get"]);
    expect(statuses.at(-1)).toEqual(granted);
    root.render(createElement(Screen, { name: "b" }));
    await root.whenCommitted();
    expect(released).toEqual(["a"]);
    root.unmount();
    expect(released).toEqual(["a", "b"]);
  });

  it("keeps a shared object active when a lifecycle update throws or rejects", async () => {
    const { root, core } = await load();
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const object = new core.SharedObject();
    const update = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("native update threw");
      })
      .mockRejectedValueOnce(new Error("native update rejected"));
    const release = vi.fn().mockRejectedValue(new Error("native release rejected"));
    function Screen({ version }: { version: number }) {
      core.useReleasingSharedObjectWithLifecycle(
        { factory: () => object, shouldRecreate: () => false, update, release },
        [version],
      );
      return null;
    }
    try {
      for (const version of [0, 1, 2, 3]) {
        root.render(createElement(Screen, { version }));
        await root.whenCommitted();
      }
      expect(update.mock.calls).toEqual([
        [object, { previousDependencies: [0], dependencies: [1] }],
        [object, { previousDependencies: [1], dependencies: [2] }],
        [object, { previousDependencies: [2], dependencies: [3] }],
      ]);
      expect(warn.mock.calls.map(([code]) => code)).toEqual(["C03_SHARED_OBJECT_UPDATE"]);
      expect(release).not.toHaveBeenCalled();
    } finally {
      root.unmount();
    }
    await Promise.resolve();
    expect(release).toHaveBeenCalledExactlyOnceWith(object);
    expect(warn.mock.calls.map(([code]) => code)).toEqual([
      "C03_SHARED_OBJECT_UPDATE",
      "C03_SHARED_OBJECT_RELEASE",
    ]);
  });

  it("keeps a failed automatic permission query unknown and allows an explicit retry", async () => {
    const { root, core } = await load();
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const denied = {
      status: core.PermissionStatus.DENIED,
      granted: false,
      canAskAgain: true,
      expires: "never" as const,
    };
    const failure = new Error("permission transport unavailable");
    let queries = 0;
    const usePermission = core.createPermissionHook({
      getMethod: async () => {
        if (++queries < 3) throw failure;
        return denied;
      },
      requestMethod: async () => denied,
    });
    let permission!: ReturnType<typeof usePermission>;
    function Screen() {
      permission = usePermission();
      return null;
    }
    try {
      root.render(createElement(Screen));
      await root.whenCommitted();
      await Promise.resolve();
      expect(permission[0]).toBeNull();
      expect(queries).toBe(1);
      await expect(permission[2]()).rejects.toBe(failure);
      await expect(permission[2]()).resolves.toEqual(denied);
      await vi.waitFor(() => expect(permission[0]).toEqual(denied));
      expect(warn.mock.calls.filter(([code]) => code === "C03_EXPO_PERMISSION")).toHaveLength(1);
    } finally {
      root.unmount();
    }
  });

  it("keeps opaque permission options intact without repeating an unchanged automatic query", async () => {
    const { root, core } = await load();
    const denied = {
      status: core.PermissionStatus.DENIED,
      granted: false,
      canAskAgain: true,
      expires: "never" as const,
    };
    type Scope = { self?: Scope };
    type Options = { scope: Scope; revision: bigint };
    const scope: Scope = {};
    scope.self = scope;
    const getMethod = vi.fn(async (_options?: Options) => denied);
    const requestMethod = vi.fn(async (_options?: Options) => denied);
    const usePermission = core.createPermissionHook({ getMethod, requestMethod });
    let permission!: ReturnType<typeof usePermission>;
    function Screen({ revision }: { revision: bigint }) {
      permission = usePermission({ scope, revision });
      return null;
    }
    const render = async (revision: bigint) => {
      root.render(createElement(Screen, { revision }));
      await root.whenCommitted();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    try {
      await render(1n);
      expect(permission[0]).toEqual(denied);
      expect(getMethod).toHaveBeenCalledExactlyOnceWith({ scope, revision: 1n });
      expect(getMethod.mock.calls[0][0]?.scope).toBe(scope);
      await render(1n);
      expect(getMethod).toHaveBeenCalledTimes(1);
      await render(2n);
      expect(getMethod).toHaveBeenCalledTimes(2);
      expect(getMethod).toHaveBeenLastCalledWith({ scope, revision: 2n });
      await expect(permission[1]()).resolves.toEqual(denied);
      expect(requestMethod).toHaveBeenCalledExactlyOnceWith({ scope, revision: 2n });
    } finally {
      root.unmount();
    }
  });

  it("keeps the newest permission after a query for retired options finishes", async () => {
    const { root, core } = await load();
    const denied = {
      status: core.PermissionStatus.DENIED,
      granted: false,
      canAskAgain: true,
      expires: "never" as const,
    };
    const granted = { ...denied, status: core.PermissionStatus.GRANTED, granted: true };
    let resolveOlder!: (permission: typeof granted) => void;
    const older = new Promise<typeof granted>((resolve) => {
      resolveOlder = resolve;
    });
    type Options = { scope: "earlier" | "current" };
    const getMethod = vi.fn(async (options?: Options) =>
      options?.scope === "earlier" ? older : denied,
    );
    const usePermission = core.createPermissionHook({
      getMethod,
      requestMethod: async () => granted,
    });
    let permission!: ReturnType<typeof usePermission>;
    function Screen(options: Options) {
      permission = usePermission(options);
      return null;
    }
    try {
      root.render(createElement(Screen, { scope: "earlier" }));
      await root.whenCommitted();
      expect(getMethod).toHaveBeenCalledExactlyOnceWith({ scope: "earlier" });
      root.render(createElement(Screen, { scope: "current" }));
      await root.whenCommitted();
      await vi.waitFor(() => expect(permission[0]).toEqual(denied));
      resolveOlder(granted);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await root.whenCommitted();
      expect(permission[0]).toEqual(denied);
      expect(getMethod).toHaveBeenCalledTimes(2);
      await expect(permission[1]()).resolves.toEqual(granted);
      await vi.waitFor(() => expect(permission[0]).toEqual(granted));
    } finally {
      root.unmount();
    }
  });

  it("keeps the current permission after StrictMode restarts the effect", async () => {
    const { root, core } = await load(true);
    const denied = {
      status: core.PermissionStatus.DENIED,
      granted: false,
      canAskAgain: true,
      expires: "never" as const,
    };
    const granted = { ...denied, status: core.PermissionStatus.GRANTED, granted: true };
    let finishFirst!: (permission: typeof denied | typeof granted) => void;
    const first = new Promise<typeof denied | typeof granted>((resolve) => {
      finishFirst = resolve;
    });
    const getMethod = vi
      .fn<() => typeof first>()
      .mockReturnValueOnce(first)
      .mockResolvedValue(denied);
    const usePermission = core.createPermissionHook({
      getMethod,
      requestMethod: async () => denied,
    });
    const observations: Array<ReturnType<typeof usePermission>[0]> = [];
    function Screen() {
      observations.push(usePermission()[0]);
      return null;
    }
    try {
      root.render(createElement(Screen));
      await root.whenCommitted();
      expect(getMethod).toHaveBeenCalledTimes(2);
      await vi.waitFor(() => expect(observations.at(-1)).toEqual(denied));
      finishFirst(granted);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await root.whenCommitted();
      expect(observations).not.toContain(granted);
      expect(observations.at(-1)).toEqual(denied);
    } finally {
      root.unmount();
    }
  });

  it("registers a web module under its name, and reload does nothing", async () => {
    const { root, core } = await load();
    class Web extends core.NativeModule {
      answer() {
        return 42;
      }
    }
    const instance = core.registerWebModule(Web, "ExpoWeb");
    expect(core.requireNativeModule("ExpoWeb")).toBe(instance);
    expect(core.requireOptionalNativeModule("ExpoWeb")).toBe(instance);
    await expect(core.reloadAppAsync("test")).resolves.toBeUndefined();
    expect(core.createSnapshotFriendlyRef<number>().current).toBeNull();
    expect(JSON.stringify(core.createSnapshotFriendlyRef())).toBe('"[React.ref]"');
    expect(Object.keys(core.NativeModulesProxy)).toEqual([]);
    root.unmount();
  });
});

describe("expo/devtools, expo/internal/install-global and the router internals", () => {
  it("gives dev tools an unconnected client, so a panel never needs a dev server", async () => {
    vi.resetModules();
    const devtools = await import("./expoDevtools");
    const client = await devtools.getDevToolsPluginClientAsync("sqlite", {
      websocketBinaryType: "arraybuffer",
    });
    expect(client.isConnected()).toBe(false);
    const messages: unknown[] = [];
    const subscription = client.addMessageListener("ping", (params) => messages.push(params));
    client.sendMessage("pong", {});
    subscription.remove();
    await client.closeAsync();
    expect(messages).toEqual([]);
    expect(devtools.useDevToolsPluginClient("sqlite")).toBeNull();
  });

  it("installs a global that is made on first use", async () => {
    const { installGlobal } = await import("./expoInstallGlobal");
    const make = vi.fn(() => ({ made: true }));
    installGlobal("__rnrLazyGlobal", make);
    expect(make).not.toHaveBeenCalled();
    const global = globalThis as unknown as { __rnrLazyGlobal: unknown };
    expect(global.__rnrLazyGlobal).toEqual({ made: true });
    expect(global.__rnrLazyGlobal).toBe(global.__rnrLazyGlobal);
    expect(make).toHaveBeenCalledTimes(1);
    delete (globalThis as { __rnrLazyGlobal?: unknown }).__rnrLazyGlobal;
  });

  it("names a route from a navigation state", async () => {
    const { getRouteInfoFromState, internalNavigationEvents } =
      await import("../navigation/expoRouterGlobalState");
    const info = getRouteInfoFromState({
      index: 1,
      routes: [
        { name: "index" },
        {
          name: "(tabs)",
          state: { index: 0, routes: [{ name: "profile", params: { id: "7" } }] },
        },
      ],
    });
    expect(info.pathname).toBe("/profile");
    expect(info.segments).toEqual(["(tabs)", "profile"]);
    expect(info.params).toEqual({ id: "7" });
    expect(internalNavigationEvents.addListener("actionDispatched", () => {}).remove).toBeTypeOf(
      "function",
    );
  });

  it("names the available Expo route when a restored navigation index or child route is invalid", async () => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getRouteInfoFromState } = await import("../navigation/expoRouterGlobalState");
    for (const index of [-3, NaN]) {
      expect(
        getRouteInfoFromState({
          index,
          routes: [
            { name: "home", params: { id: 1 }, state: { routes: [undefined as never] } },
            { name: "other" },
          ],
        }),
      ).toMatchObject({ segments: ["home"], pathname: "/home", params: { id: 1 } });
    }
    expect(warn.mock.calls.filter(([code]) => code === "RNR_EXPO_ROUTE_STATE")).toHaveLength(1);
  });

  it("stops route naming before following a repeated Expo navigation state", async () => {
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { getRouteInfoFromState } = await import("../navigation/expoRouterGlobalState");
    const state: Parameters<typeof getRouteInfoFromState>[0] = {};
    let lookups = 0;
    const route = { name: "dashboard" };
    Object.defineProperty(route, "state", {
      get: () => (++lookups < 4 ? state : undefined),
    });
    state.routes = [route];
    expect(getRouteInfoFromState(state)).toMatchObject({
      segments: ["dashboard"],
      pathname: "/dashboard",
    });
    expect(lookups).toBe(1);
    expect(warn.mock.calls.filter(([code]) => code === "RNR_EXPO_ROUTE_STATE")).toHaveLength(1);
  });
});

it("refuses protection actions from an unavailable Expo module", async () => {
  const { root, core } = await load();
  try {
    const module = core.requireNativeModule<{
      verifyAsync(): Promise<void>;
      encrypt(): void;
      isAvailableAsync(): Promise<boolean>;
    }>("ExpoProtectionFixture");
    await expect(module.verifyAsync()).rejects.toMatchObject({ code: "ERR_UNAVAILABLE" });
    expect(() => module.encrypt()).toThrow();
    await expect(module.isAvailableAsync()).resolves.toBe(false);
  } finally {
    root.unmount();
  }
});

it("answers Expo status probes and refuses unavailable actions", async () => {
  const { root, core } = await load();
  try {
    const auth = core.requireNativeModule<Record<string, () => unknown>>("ExpoAuthFixture");
    expect(() => auth.signIn()).toThrow();
    expect(() => auth.signOut()).toThrow();
    await expect(auth.hasValidCredentialsAsync()).resolves.toBe(false);
    await expect(auth.isAuthenticatedAsync()).resolves.toBe(false);
    await expect(auth.cancelAuthenticationAsync()).rejects.toMatchObject({
      code: "ERR_UNAVAILABLE",
    });
    expect(() => auth.removeCredentials()).toThrow();
    expect(() => auth.signMessage()).toThrow();
  } finally {
    root.unmount();
  }
});
