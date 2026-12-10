import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { beginLaunch, launchCommitted } from "../application/launchComplete";
import { developmentWarnings } from "../host/degrade.fixture";
import { bindNativeEnvironment } from "../react-native/environment";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { TurboModuleRegistry } from "../react-native/nativeModules";
import {
  provideAppManifest,
  registerNativeModule,
  runNativeSetup,
  type RokuPlatform,
} from "./nativeModuleRegistry";

const warnings = developmentWarnings();
/** The platform that the registry hands to a factory. */
let platform!: RokuPlatform;
registerNativeModule("RNPlatformProbe", (given) => {
  platform = given;
  return {};
});
beforeEach(() => {
  TurboModuleRegistry.get("RNPlatformProbe");
});
afterEach(() => {
  vi.restoreAllMocks();
});
const viewport = { width: 1280, height: 720 };

it("reads the app's config on the first read only, and null when the build gave none", () => {
  // No declaration asked for it: null, and one development warning that says how to ask.
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(platform.appManifest).toBeNull();
  expect(warn).toHaveBeenCalledWith(
    "C03_NATIVE_MODULE",
    expect.stringContaining('"appManifest": true'),
  );
  const source = vi.fn(() => ({ name: "demo", scheme: "demo" }));
  provideAppManifest(source);
  expect(source).not.toHaveBeenCalled();
  expect(platform.appManifest).toEqual({ name: "demo", scheme: "demo" });
  expect(platform.appManifest).toBe(platform.appManifest);
  expect(source).toHaveBeenCalledTimes(1);
  provideAppManifest(() => null);
  expect(platform.appManifest).toBeNull();
});

it("has no current link before a root is mounted, and finds the launch link after", () => {
  expect(platform.linking.current()).toBeNull();
  const initialURL = "shelf://item/3";
  const system = new NativeSystemState({ initialURL, linkingURL: initialURL });
  const unbind = bindNativeEnvironment({ system, viewport });
  try {
    expect(platform.linking.current()).toBe(initialURL);
    system.publish({ linkingURL: "shelf://item/4" });
    expect(platform.linking.current()).toBe("shelf://item/4");
    system.publish({ linkingURL: null });
    expect(platform.linking.current()).toBeNull();
  } finally {
    unbind();
  }
});

it("calls a link listener for later links, including one subscribed before the root mounts, until it unsubscribes", () => {
  const early = vi.fn();
  const stopEarly = platform.linking.subscribe(early);
  const system = new NativeSystemState();
  const unbind = bindNativeEnvironment({ system, viewport });
  const late = vi.fn();
  const stopLate = platform.linking.subscribe(late);
  try {
    system.publish({ linkingURL: "shelf://a" });
    expect(early.mock.calls).toEqual([["shelf://a"]]);
    expect(late.mock.calls).toEqual([["shelf://a"]]);
    stopLate();
    stopLate();
    system.publish({ linkingURL: "shelf://b" });
    expect(early.mock.calls).toEqual([["shelf://a"], ["shelf://b"]]);
    expect(late).toHaveBeenCalledTimes(1);
  } finally {
    stopEarly();
    unbind();
  }
});

it("holds Roku's launch-complete signal until released", () => {
  const retire = beginLaunch();
  try {
    const signal = vi.fn();
    platform.launch.hold();
    launchCommitted(signal);
    expect(signal).not.toHaveBeenCalled();
    platform.launch.release();
    platform.launch.release();
    expect(signal).toHaveBeenCalledOnce();
    // The launch has completed: a hold now changes nothing and does not throw.
    expect(() => platform.launch.hold()).not.toThrow();
  } finally {
    retire();
  }
});

it("registers and asks for packaged fonts through the mounted root, and does nothing before one", () => {
  expect(platform.fonts.has("Inter")).toBe(false);
  expect(() => platform.fonts.registerPackaged("Heading", "inter-bold")).not.toThrow();
  const registerPackagedFont = vi.fn();
  const unbind = bindNativeEnvironment({
    viewport,
    text: {
      hasFont: (family) => family === "Inter" || family === "inter-bold",
      registerPackagedFont,
    },
  });
  try {
    expect(platform.fonts.has("Inter")).toBe(true);
    expect(platform.fonts.has("Missing")).toBe(false);
    platform.fonts.registerPackaged("Heading", "inter-bold");
    expect(registerPackagedFont).toHaveBeenCalledExactlyOnceWith("Heading", "inter-bold");
  } finally {
    unbind();
  }
});

it("runs a setup with the platform, and starts the app when a setup throws, saying so once", () => {
  const seen = vi.fn();
  runNativeSetup("react-native-roku-expo for expo-modules-core", () => seen);
  expect(seen).toHaveBeenCalledExactlyOnceWith(platform);
  expect(warnings.count("C03_NATIVE_MODULE")).toBe(0);

  const broken = () => {
    throw new Error("no globals today");
  };
  expect(() => runNativeSetup("companion for library-a", () => broken)).not.toThrow();
  expect(() => runNativeSetup("companion for library-a", () => broken)).not.toThrow();
  expect(warnings.count("C03_NATIVE_MODULE")).toBe(1);
  expect(warnings.all()[0]).toContain("companion for library-a");
  expect(warnings.all()[0]).toContain("no globals today");
  // A file that fails to load is a setup that throws.
  expect(() =>
    runNativeSetup("companion for library-b", () => {
      throw new Error("Cannot find module");
    }),
  ).not.toThrow();
  expect(warnings.count("C03_NATIVE_MODULE")).toBe(2);
});
