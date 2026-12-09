import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { NativeDeviceDescription } from "../react-native/nativeRoot.types";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
/** Loads the module under test the way an app loads: after its native root exists.
 * Fresh module instances, so the root and the module share one environment. */
async function mounted<T>(load: () => Promise<T>, facts: NativeDeviceDescription = {}) {
  vi.resetModules();
  const { createNativeRoot } = await import("../react-native/createNativeRoot");
  const { NativeSystemState } = await import("../react-native/NativeSystemState");
  const { Text } = await import("../react-native/primitives");
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text,
    system: new NativeSystemState({ timeZone: "Europe/Paris" }),
    describeDevice: () => ({
      model: "3941X",
      modelName: "Express",
      osVersion: "16.0.4",
      osBuild: "4184",
      locale: "fr_FR",
      country: "FR",
      appId: "dev",
      appTitle: "Mon app",
      appVersion: "2.1.7",
      ...facts,
    }),
  });
  root.render(createElement(Text, {}, "app"));
  try {
    return await load();
  } finally {
    root.unmount();
  }
}

describe("Expo device modules on Roku", () => {
  it("reports a device when expo-device is imported before any root has mounted", async () => {
    vi.resetModules();
    const Device = await import("./expoDevice");
    expect(Device.isDevice).toBe(true);
  });

  it("describes the device through expo-device", async () => {
    const Device = await mounted(() => import("./expoDevice"));
    expect(Device.deviceType).toBe(Device.DeviceType.TV);
    expect(Device.modelName).toBe("Express");
    expect(Device.modelId).toBe("3941X");
    expect(Device.brand).toBe("Roku");
    expect(Device.osName).toBe("Roku OS");
    expect(Device.osVersion).toBe("16.0.4");
    expect(Device.totalMemory).toBeNull();
    expect(await Device.getDeviceTypeAsync()).toBe(Device.DeviceType.TV);
    await expect(Device.getUptimeAsync()).rejects.toThrow(/C03_EXPO_DEVICE/);
  });

  it("uses app info for a sideloaded channel and rejects unknown rooting status", async () => {
    await mounted(async () => {
      const device = await import("./expoDevice");
      expect(device.isDevice).toBe(true);
      await expect(device.isSideLoadingEnabledAsync()).resolves.toBe(true);
      await expect(device.isRootedExperimentalAsync()).rejects.toThrow(/unknown/i);
    });
  });

  it("does not infer device integrity from a production channel or an emulator", async () => {
    await mounted(
      async () => {
        const device = await import("./expoDevice");
        expect(device.isDevice).toBe(false);
        await expect(device.isSideLoadingEnabledAsync()).rejects.toThrow(/unknown/i);
      },
      { appId: "12345", model: "2900X" },
    );
  });

  it("describes the channel through expo-application", async () => {
    const Application = await mounted(() => import("./expoApplication"));
    expect(Application.applicationName).toBe("Mon app");
    expect(Application.applicationId).toBe("dev");
    expect(Application.nativeApplicationVersion).toBe("2.1.7");
    expect(Application.nativeBuildVersion).toBe("7");
    expect(await Application.getApplicationReleaseTypeAsync()).toBe(
      Application.ApplicationReleaseType.DEVELOPMENT,
    );
    expect(Application.getAndroidId()).toBe("");
  });

  it("gives one locale and calendar through expo-localization", async () => {
    const Localization = await mounted(async () => {
      const module = await import("./expoLocalization");
      return { locales: module.getLocales(), calendars: module.getCalendars() };
    });
    expect(Localization.locales).toEqual([
      {
        languageTag: "fr-FR",
        languageCode: "fr",
        languageScriptCode: null,
        regionCode: "FR",
        languageRegionCode: "FR",
        currencyCode: "EUR",
        currencySymbol: "€",
        languageCurrencyCode: "EUR",
        languageCurrencySymbol: "€",
        decimalSeparator: ",",
        digitGroupingSeparator: " ",
        textDirection: "ltr",
        measurementSystem: "metric",
        temperatureUnit: "celsius",
      },
    ]);
    expect(Localization.calendars).toEqual([
      { calendar: "gregory", uses24hourClock: true, firstWeekday: 2, timeZone: "Europe/Paris" },
    ]);
  });

  it("keeps useLocales and useCalendars stable while the locale stays the same", async () => {
    const result = await mounted(async () => {
      const module = await import("./expoLocalization");
      return [
        module.useLocales(),
        module.useLocales(),
        module.useCalendars(),
        module.useCalendars(),
      ];
    });
    expect(result[0]).toBe(result[1]);
    expect(result[2]).toBe(result[3]);
  });
});
