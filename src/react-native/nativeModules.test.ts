import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDevWarnings } from "./devWarning";
import { bindNativeEnvironment, NativeModules } from "./environment";
import { resetNativeModuleStubs } from "./nativeModuleStubs";
import { requireNativeComponent, TurboModuleRegistry } from "./nativeModules";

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

it("says how to replace a library's native view when code asks for one", () => {
  expect(() => requireNativeComponent("RNCWebView")).toThrow("C03_NATIVE_COMPONENT");
  expect(() => requireNativeComponent("RNCWebView")).toThrow(/roku\.config\.json "modules"/);
  expect(() => requireNativeComponent("RNCWebView")).toThrow(/\.roku\.tsx file/);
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

  it("keeps Roku's own modules ahead of stubs", () => {
    expect(Object.keys(NativeModules)).toEqual(["RokuCapabilities"]);
    // Before a root is mounted a library still gets something it can import.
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
  });
});

describe("NativeModules", () => {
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
    for (const name of [
      "getValueAsync",
      "requestPermission",
      "fetchToken",
      "authenticate",
      "promptUser",
    ])
      expect(stub[name]()).toBeInstanceOf(Promise);
    await expect(stub.getValueAsync()).resolves.toBeUndefined();
    for (const name of ["getValue", "isEnabled", "requestor", "setFetchSize", "play"])
      expect(stub[name]()).toBeUndefined();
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
  const bundled = async (development: boolean) =>
    (
      await build({
        entryPoints: [fileURLToPath(new URL("./createNativeRoot.ts", import.meta.url))],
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
  const production = await bundled(false);
  for (const text of messages) expect(production).not.toContain(text);
  // The stubs themselves still work in production.
  expect(production).toContain("getConstants");
  const development = await bundled(true);
  for (const text of messages) expect(development).toContain(text);
});
