import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import Localize, { findBestLanguageTag, getLocales } from "./localize";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
function withDevice(locale: string, country: string, run: () => void | Promise<void>) {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text,
    system: new NativeSystemState({ timeZone: "America/Chicago" }),
    describeDevice: () => ({ locale, country }),
  });
  root.render(createElement(Text, {}, "app"));
  return Promise.resolve(run()).finally(() => root.unmount());
}

describe("react-native-localize on Roku", () => {
  it("reads the device locale, country and time zone", () =>
    withDevice("en_US", "US", () => {
      expect(getLocales()).toEqual([
        { languageCode: "en", countryCode: "US", languageTag: "en-US", isRTL: false },
      ]);
      expect(Localize.getCountry()).toBe("US");
      expect(Localize.getCurrencies()).toEqual(["USD"]);
      expect(Localize.getTimeZone()).toBe("America/Chicago");
      expect(Localize.uses24HourClock()).toBe(false);
      expect(Localize.usesMetricSystem()).toBe(false);
      expect(Localize.getTemperatureUnit()).toBe("fahrenheit");
      expect(Localize.getNumberFormatSettings()).toEqual({
        decimalSeparator: ".",
        groupingSeparator: ",",
      });
      expect(findBestLanguageTag(["fr", "en-GB", "en-US"])).toEqual({
        languageTag: "en-US",
        isRTL: false,
      });
      expect(findBestLanguageTag(["fr", "en"])).toEqual({ languageTag: "en", isRTL: false });
      expect(findBestLanguageTag(["fr", "de"])).toBeUndefined();
    }));

  it("follows other countries' conventions", () =>
    withDevice("de_DE", "DE", () => {
      expect(Localize.getCurrencies()).toEqual(["EUR"]);
      expect(Localize.uses24HourClock()).toBe(true);
      expect(Localize.usesMetricSystem()).toBe(true);
      expect(Localize.getTemperatureUnit()).toBe("celsius");
      expect(Localize.getNumberFormatSettings()).toEqual({
        decimalSeparator: ",",
        groupingSeparator: ".",
      });
    }));

  it("marks right-to-left languages and leaves an unknown currency empty", () =>
    withDevice("ar_AE", "AE", () => {
      expect(getLocales()[0]).toMatchObject({ languageTag: "ar-AE", isRTL: true });
      expect(Localize.getCurrencies()).toEqual([]);
    }));

  it("refuses the app language settings screen", async () => {
    await expect(Localize.openAppLanguageSettings()).rejects.toThrow(/C03_LOCALIZE_SETTINGS/);
  });
});
