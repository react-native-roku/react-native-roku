import { createElement } from "react";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { resetDevWarnings } from "./devWarning";
import { bindNativeEnvironment, NativeModules } from "./environment";
import { resetNativeModuleStubs } from "./nativeModuleStubs";
import { NativeEventEmitter, requireNativeComponent, TurboModuleRegistry } from "./nativeModules";
import { View } from "./primitives";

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

it("draws the children of a native component that has no Roku view manager, with one warning", async () => {
  const WebView = requireNativeComponent("RNCWebView");
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, {
      viewport: { width: 400, height: 300 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
    });
  try {
    root.render(
      createElement(
        View,
        null,
        createElement(WebView, { style: { width: 10, height: 10 } } as never),
        createElement(WebView, null),
        createElement(requireNativeComponent("RNCWebView"), null),
      ),
    );
    await root.whenCommitted();
    const warned = warn.mock.calls.filter((call: unknown[]) => call[0] === "C03_NATIVE_COMPONENT");
    expect(warned).toHaveLength(1);
    expect(String(warned[0]![1])).toContain("RNCWebView");
    expect(String(warned[0]![1])).toContain("roku.config.json");
  } finally {
    root.unmount();
  }
});

describe("TurboModuleRegistry", () => {
  it("keeps get() returning null, quietly, for libraries that probe", () => {
    expect(TurboModuleRegistry.get("RNHapticFeedback")).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("returns a warning stub from getEnforcing instead of throwing", () => {
    const module = TurboModuleRegistry.getEnforcing("RNHapticFeedback") as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toBe("RNR_NATIVE_MODULE_UNAVAILABLE");
    expect(warn.mock.calls[0]![1]).toMatch(/"RNHapticFeedback" is not available on Roku/);
    expect(warn.mock.calls[0]![1]).toMatch(/roku\.config\.json "modules"/);
    expect(module.trigger!("impact")).toBeUndefined();
    expect(module.trigger!("impact")).toBeUndefined();
    // One warning for the module and one for its first call, not one per call.
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[1]![1]).toMatch(/RNHapticFeedback\.trigger\(\) does nothing on Roku/);
    expect(TurboModuleRegistry.getEnforcing("RNHapticFeedback")).toBe(module);
  });

  it("loads a library that calls getEnforcing while it is imported", () => {
    // What a codegen'd NativeFoo.ts does at module scope, then what the
    // library does with it.
    const native = TurboModuleRegistry.getEnforcing("RNSomeLibrary") as Record<string, any>;
    const constants = native.getConstants();
    expect(constants).toEqual({});
    expect(native.setEnabled(true)).toBeUndefined();
    expect(native.addListener("change")).toBeUndefined();
    expect(native.removeListeners(1)).toBeUndefined();
    expect(String(native.EVENT_NAME)).toBe("undefined");
  });

  it.each(["constructor", "toString", "__proto__"])(
    "returns the ordinary fallback for the unregistered React Native module %s",
    async (name) => {
      expect(TurboModuleRegistry.get(name)).toBeNull();
      expect(warn).not.toHaveBeenCalled();
      const required = TurboModuleRegistry.getEnforcing(name) as {
        getConstants(): object;
        fetchValue(): Promise<undefined>;
      };
      expect(required).toBeTypeOf("object");
      expect(required.getConstants()).toEqual({});
      await expect(required.fetchValue()).resolves.toBeUndefined();
      expect(TurboModuleRegistry.getEnforcing(name)).toBe(required);
      expect(warn.mock.calls.map((call: unknown[]) => call[0])).toEqual([
        "RNR_NATIVE_MODULE_UNAVAILABLE",
        "RNR_NATIVE_MODULE_CALL",
      ]);
    },
  );

  it("keeps Roku's own modules ahead of stubs", () => {
    // The modules for libraries (react-native-fs and the rest) are registered by the build
    // when the library is installed, so the table itself holds only Roku's own.
    expect(Object.keys(NativeModules)).toEqual(["RokuCapabilities"]);
    // A direct optional probe is quiet before the root; the enforcing lookup can be imported.
    expect(NativeModules.RokuCapabilities).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    expect(TurboModuleRegistry.getEnforcing("RokuCapabilities")).toBeTypeOf("object");
    const capabilities = { probe: async () => ({}) };
    const unbind = bindNativeEnvironment({
      viewport: { width: 1280, height: 720 },
      services: { nativeCapabilities: capabilities } as never,
    });
    try {
      expect(NativeModules.RokuCapabilities).toBe(capabilities);
      expect(TurboModuleRegistry.getEnforcing("RokuCapabilities")).toBe(capabilities);
    } finally {
      unbind();
    }
    expect(NativeModules.RokuCapabilities).toBeUndefined();
  });
});

describe("built-in native modules whose library is not installed", () => {
  const libraries = {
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

  it("matches the list the build reads", async () => {
    // @ts-expect-error The build list is plain JavaScript.
    const { builtInNativeModules } = await import("../../build/builtInNativeModules.mjs");
    expect(
      Object.fromEntries(
        builtInNativeModules.map((item: { name: string; packages: string[] }) => [
          item.name,
          item.packages[0],
        ]),
      ),
    ).toEqual(libraries);
  });

  it.each(Object.entries(libraries))(
    "gives %s a warning stub that names %s, from either lookup",
    (name, library) => {
      expect(TurboModuleRegistry.get(name)).toBeNull();
      expect(warn).not.toHaveBeenCalled();
      const stub = (NativeModules as Record<string, any>)[name];
      expect(stub.getConstants()).toEqual({});
      expect(TurboModuleRegistry.getEnforcing(name)).toBe(stub);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toBe("RNR_NATIVE_MODULE_UNAVAILABLE");
      expect(warn.mock.calls[0]![1]).toContain(
        `${name} is part of react-native-roku's support for ${library} and is included when that package is installed.`,
      );
    },
  );
});

describe("NativeModules", () => {
  it("answers React's element type probe without creating a missing native module or method", () => {
    const modules = NativeModules as Record<string, unknown>;
    expect(modules.$$typeof).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    const stub = modules.RNAbsent as Record<string, unknown>;
    expect(stub.$$typeof).toBeUndefined();
    expect(warn.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      "RNR_NATIVE_MODULE_UNAVAILABLE",
    ]);
  });

  it("lets Mixpanel choose its JavaScript SDK when the native SDK is absent", () => {
    const modules = NativeModules as Record<string, unknown>;
    expect(modules.MixpanelReactNative).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("returns a stub for a module Roku lacks", () => {
    const stub = (NativeModules as Record<string, any>).RNFoo;
    expect(stub).toBeTypeOf("object");
    expect(stub.getConstants()).toEqual({});
    expect(stub.doThing()).toBeUndefined();
    expect((NativeModules as Record<string, any>).RNFoo).toBe(stub);
    expect(warn.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      "RNR_NATIVE_MODULE_UNAVAILABLE",
      "RNR_NATIVE_MODULE_CALL",
    ]);
  });

  it("returns resolved promises only for conventionally asynchronous names", async () => {
    const stub = (NativeModules as Record<string, any>).RNAsync;
    for (const name of ["getValueAsync", "requestPermission", "fetchToken", "promptUser"])
      expect(stub[name]()).toBeInstanceOf(Promise);
    await expect(stub.getValueAsync()).resolves.toBeUndefined();
    for (const name of ["getValue", "isEnabled", "requestor", "setFetchSize", "play"])
      expect(stub[name]()).toBeUndefined();
  });

  it("refuses protection actions on missing modules in production", async () => {
    dev.__DEV__ = false;
    const legacy = (NativeModules as Record<string, unknown>).RNProtection as Record<
      string,
      () => unknown
    >;
    const turbo = TurboModuleRegistry.getEnforcing("RNTurboProtection") as Record<
      string,
      () => unknown
    >;
    for (const module of [legacy, turbo]) {
      for (const name of [
        "verify",
        "pin",
        "setCertificatePinning",
        "encrypt",
        "decrypt",
        "sign",
        "unlock",
      ])
        expect(() => module[name]()).toThrow(/security|protection/i);
      for (const name of ["authenticate", "verifyAsync", "requestIntegrityToken", "attestAsync"])
        await expect(module[name]()).rejects.toThrow(/security|protection/i);
      await expect(module.fetchToken()).resolves.toBeUndefined();
      expect(module.play()).toBeUndefined();
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it("is not mistaken for a promise, an ES module or data", () => {
    const stub = (NativeModules as Record<string, any>).RNProbe;
    expect(stub.then).toBeUndefined();
    expect(stub.default).toBeUndefined();
    expect(stub.__esModule).toBeUndefined();
    expect(stub.toJSON).toBeUndefined();
    expect(stub[Symbol.iterator]).toBeUndefined();
    expect(JSON.stringify({ stub })).toBe('{"stub":{}}');
    expect((NativeModules as Record<string, unknown>).then).toBeUndefined();
    expect((NativeModules as Record<string, unknown>).__esModule).toBeUndefined();
    expect(Promise.resolve(stub)).resolves.toBe(stub);
  });

  it("is silent in production but still returns working stubs", () => {
    dev.__DEV__ = false;
    const stub = (NativeModules as Record<string, any>).RNQuiet;
    expect(stub.work()).toBeUndefined();
    expect(TurboModuleRegistry.getEnforcing("RNQuiet2")).toBeTypeOf("object");
    expect(warn).not.toHaveBeenCalled();
  });
});

it("drops the stub and fallback warnings from a production bundle", async () => {
  const { build } = await import("esbuild");
  const bundled = async (development: boolean, useRegistry: boolean) =>
    (
      await build({
        stdin: {
          contents:
            'export * from "./createNativeRoot";' +
            'export { EventEmitter } from "./nativeModules";' +
            (useRegistry ? 'export { NativeModules } from "./environment";' : ""),
          resolveDir: fileURLToPath(new URL(".", import.meta.url)),
        },
        bundle: true,
        write: false,
        format: "esm",
        platform: "neutral",
        packages: "external",
        plugins: [
          {
            name: "external-yoga",
            setup(context) {
              context.onResolve({ filter: /yogaAssembly(\.inlined)?\.mjs$/ }, (args) => ({
                path: args.path,
                external: true,
              }));
            },
          },
        ],
        logLevel: "silent",
        define: { __DEV__: JSON.stringify(development) },
      })
    ).outputFiles[0]!.text;
  const messages = [
    "does nothing on Roku",
    "is not available on Roku",
    "has no roku, native or default value",
  ];
  const production = await bundled(false, true);
  for (const text of messages) expect(production).not.toContain(text);
  // The stubs themselves still work in production.
  expect(production).toContain("getConstants");
  const development = await bundled(true, true);
  for (const text of messages) expect(development).toContain(text);
  expect(production).toContain("RokuCapabilities");
  // The modules for libraries come with the library (the build registers them), not with NativeModules.
  for (const name of [
    "RNFSManager",
    "RNKeychainManager",
    "RNEncryptedStorage",
    "RNVectorIcons",
    "RNPurchases",
    "TrackPlayerModule",
    "AmplitudeReactNative",
    "AnalyticsReactNative",
    "Sovran",
  ])
    expect(production).not.toContain(name);
  const withoutRegistry = await bundled(false, false);
  expect(withoutRegistry).not.toContain("RokuCapabilities");
});

it("NativeEventEmitter counts and clears listeners as React Native's does, and tells the native module", () => {
  const calls: string[] = [];
  const native = {
    addListener: (name: string) => calls.push(`add ${name}`),
    removeListeners: (count: number) => calls.push(`remove ${count}`),
  };
  const emitter = new NativeEventEmitter(native);
  const seen: unknown[] = [];
  const first = emitter.addListener("changed", (value) => seen.push(value));
  emitter.addListener("changed", (value) => seen.push(value));
  expect(emitter.listenerCount("changed")).toBe(2);
  emitter.emit("changed", 1);
  expect(seen).toEqual([1, 1]);
  first.remove();
  expect(emitter.listenerCount("changed")).toBe(1);
  emitter.removeAllListeners("changed");
  expect(emitter.listenerCount("changed")).toBe(0);
  expect(calls).toEqual(["add changed", "add changed", "remove 1", "remove 1"]);
  // A stub native module is a valid argument: its listener protocol does nothing.
  const stubbed = new NativeEventEmitter(TurboModuleRegistry.getEnforcing("RNCSomething") as never);
  stubbed.addListener("x", () => {}).remove();
});
