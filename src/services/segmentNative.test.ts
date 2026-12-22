import { expect, it, vi } from "vitest";
import analyticsFactory from "../../legacy/builtInModules/AnalyticsReactNative";
import sovranFactory from "../../legacy/builtInModules/Sovran";
import {
  bindNativeEnvironment,
  NativeModules as platformModules,
} from "../react-native/environment";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { registerNativeModule } from "./nativeModuleRegistry";

// The build registers these when the Segment libraries are installed.
registerNativeModule("AnalyticsReactNative", analyticsFactory);
registerNativeModule("Sovran", sovranFactory);
const NativeModules = platformModules as Record<string, any>;

it("reports Segment context from the mounted environment and respects device ID opt-in", async () => {
  const system = new NativeSystemState({
    network: { connected: true, connectionType: "WiFiConnection" },
    timeZone: "America/New_York",
  });
  const release = bindNativeEnvironment({
    system,
    viewport: { width: 1280, height: 720 },
    describeDevice: () => ({
      model: "4800X",
      modelName: "Ultra",
      vendor: "Roku",
      locale: "en_US",
      appTitle: "Fixture",
      appVersion: "1.2.3",
      appId: "dev",
      osVersion: "16.0",
      uniqueId: "channel-only",
    }),
  });
  try {
    await expect(NativeModules.AnalyticsReactNative.getContextInfo()).resolves.toMatchObject({
      appName: "Fixture",
      appVersion: "1.2.3",
      buildNumber: "3",
      osName: "Roku OS",
      networkType: "wifi",
      locale: "en-US",
      screenWidth: 1280,
      screenHeight: 720,
      screenDensity: 1,
      timezone: "America/New_York",
      deviceType: "tv",
      deviceId: undefined,
    });
    await expect(
      NativeModules.AnalyticsReactNative.getContextInfo({ collectDeviceId: true }),
    ).resolves.toMatchObject({ deviceId: "channel-only" });
    system.publish({ network: { connected: false, connectionType: "WiFiConnection" } });
    await expect(
      NativeModules.AnalyticsReactNative.getContextInfo({ collectDeviceId: false }),
    ).resolves.toMatchObject({ networkType: "none", deviceId: undefined });
    expect(NativeModules.Sovran.getConstants()).toEqual({
      ON_STORE_ACTION: "RokuSovranStoreAction",
    });
  } finally {
    release();
  }
});

it("omits retired screen facts without invoking the pre-root viewport fallback", async () => {
  const retire = bindNativeEnvironment({ viewport: { width: 800, height: 450 } });
  retire();
  vi.stubGlobal("__RNR_STRICT_FALLBACK_CODES__", ["C01_ENVIRONMENT"]);
  try {
    await expect(NativeModules.AnalyticsReactNative.getContextInfo()).resolves.toMatchObject({
      deviceType: "tv",
      screenWidth: undefined,
      screenHeight: undefined,
      screenDensity: undefined,
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
