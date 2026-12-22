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

  it.each([
    "constructor",
    "toString",
    "__proto__",
    "RNMissingStore",
    "RNAuth",
    "RNPayments",
    "RNHapticFeedback",
  ])("rejects missing required modules in both profiles: %s", (name) => {
    for (const development of [true, false]) {
      dev.__DEV__ = development;
      expect(TurboModuleRegistry.get(name)).toBeNull();
      expect(() => TurboModuleRegistry.getEnforcing(name)).toThrow("could not be found");
    }
    expect(warn).not.toHaveBeenCalled();
  });
  it("allows only reviewed helpers and rejects unknown writes in production", async () => {
    dev.__DEV__ = false;
    const shim = TurboModuleRegistry.getEnforcing("RNSound") as Record<string, () => unknown>;
    expect(shim.getDirectories()).toHaveProperty("MainBundlePath");
    await expect(shim.setItemAsync()).rejects.toThrow(/C03_NATIVE_MODULE/);
    expect(() => shim.store()).toThrow(/C03_NATIVE_MODULE/);
    expect(warn).not.toHaveBeenCalled();
  });

  it("keeps Roku's own modules ahead of stubs", () => {
    // The modules for libraries (react-native-fs and the rest) are registered by the build
    // when the library is installed, so the table itself holds only Roku's own.
    expect(Object.keys(NativeModules)).toEqual(["RokuCapabilities"]);
    // Before mounting, the device service is unavailable.
    expect(NativeModules.RokuCapabilities).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    expect(() => TurboModuleRegistry.getEnforcing("RokuCapabilities")).toThrow(
      "could not be found",
    );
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

  it.each(Object.entries(libraries))("does not fabricate %s for %s", (name) => {
    expect(TurboModuleRegistry.get(name)).toBeNull();
    expect((NativeModules as Record<string, unknown>)[name]).toBeUndefined();
    expect(() => TurboModuleRegistry.getEnforcing(name)).toThrow("could not be found");
  });
});

it("does not manufacture a legacy native module or an interop probe", () => {
  const modules = NativeModules as Record<string, unknown>;
  for (const name of ["RNAbsent", "RNStorage", "$$typeof", "then", "__esModule"])
    expect(modules[name]).toBeUndefined();
  expect(modules.MixpanelReactNative).toBeNull();
  expect(warn).not.toHaveBeenCalled();
});
it("exposes reviewed shims without thenables or serialized state", async () => {
  const shim = (NativeModules as Record<string, any>).RNSound;
  expect(shim).toBe(TurboModuleRegistry.getEnforcing("RNSound"));
  for (const key of ["then", "default", "__esModule", "toJSON", Symbol.iterator])
    expect(shim[key]).toBeUndefined();
  expect(JSON.stringify({ shim })).toBe('{"shim":{}}');
  await expect(Promise.resolve(shim)).resolves.toBe(shim);
  expect(warn).toHaveBeenCalledTimes(1);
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
    "Only its documented compatibility helpers",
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
  const stubbed = new NativeEventEmitter(TurboModuleRegistry.getEnforcing("RNSound") as never);
  stubbed.addListener("x", () => {}).remove();
});
