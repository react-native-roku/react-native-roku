import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetDevWarnings } from "../react-native/devWarning";
import { NativeModules as platformModules } from "../react-native/environment";
import { registeredNativeModules, resetNativeModuleStubs } from "../react-native/nativeModuleStubs";
import { TurboModuleRegistry } from "../react-native/nativeModules";
import { declareNativeModuleAbsent, registerNativeModule } from "./nativeModuleRegistry";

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

it("answers a name that nobody declared absent as before, before and after the hook exists", () => {
  expect(registeredNativeModules.find).toBeUndefined();
  expect(NativeModules.RNLibraryNobodyRegistered).toBeUndefined();
  expect(() => TurboModuleRegistry.getEnforcing("RNLibraryNobodyRegistered")).toThrow(
    "could not be found",
  );
  declareNativeModuleAbsent("EXSomethingElse");
  expect(registeredNativeModules.find).toBeTypeOf("function");
  expect(TurboModuleRegistry.get("EXNeverDeclared")).toBeNull();
  expect(NativeModules.EXNeverDeclared2).toBeUndefined();
  expect(() => TurboModuleRegistry.getEnforcing("EXNeverDeclared3")).toThrow("could not be found");
  expect(warn).not.toHaveBeenCalled();
});

it("reads a name declared absent as not there, in all three routes, with no warning", () => {
  declareNativeModuleAbsent("EXDevLauncher");
  expect(NativeModules.EXDevLauncher).toBeUndefined();
  expect("EXDevLauncher" in NativeModules).toBe(false);
  expect(Object.hasOwn(NativeModules, "EXDevLauncher")).toBe(false);
  expect(TurboModuleRegistry.get("EXDevLauncher")).toBeNull();
  let failure: unknown;
  try {
    TurboModuleRegistry.getEnforcing("EXDevLauncher");
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(Error);
  expect((failure as Error).message).toBe(
    "TurboModuleRegistry.getEnforcing(...): 'EXDevLauncher' could not be found. Check the native module name and Roku binding in docs/library-support.md.",
  );
  expect(warn).not.toHaveBeenCalled();
});

it("accepts the same declaration twice", () => {
  declareNativeModuleAbsent("EXTwice");
  expect(() => declareNativeModuleAbsent("EXTwice")).not.toThrow();
  expect(TurboModuleRegistry.get("EXTwice")).toBeNull();
});

it("lets a real module win over an absent declaration made before it", () => {
  declareNativeModuleAbsent("EXRealAfter");
  const module = { ping: () => "pong" };
  registerNativeModule("EXRealAfter", () => module);
  expect(NativeModules.EXRealAfter).toBe(module);
  expect(TurboModuleRegistry.get("EXRealAfter")).toBe(module);
  expect(TurboModuleRegistry.getEnforcing("EXRealAfter")).toBe(module);
  expect(warn).not.toHaveBeenCalled();
});

it("lets a real module win over an absent declaration made after it", () => {
  const module = {};
  registerNativeModule("EXRealBefore", () => module);
  declareNativeModuleAbsent("EXRealBefore");
  expect(NativeModules.EXRealBefore).toBe(module);
  expect(TurboModuleRegistry.get("EXRealBefore")).toBe(module);
  expect(TurboModuleRegistry.getEnforcing("EXRealBefore")).toBe(module);
});
