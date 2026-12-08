import { degraded } from "../host/degrade";
import { nativeDeviceDescription, nativeTimeZone } from "../react-native/environment";

/**
 * `react-native-localize` on Roku, from the device's `currentLocale` (such as
 * `en_US`), its country and its time zone. Roku has one locale, so
 * `getLocales()` has one entry. Number, clock and unit conventions follow the
 * country and language with a small table; an unknown country gives no
 * currency.
 */

export interface Locale {
  readonly languageCode: string;
  readonly scriptCode?: string;
  readonly countryCode: string;
  readonly languageTag: string;
  readonly isRTL: boolean;
}
export interface NumberFormatSettings {
  readonly decimalSeparator: string;
  readonly groupingSeparator: string;
}
export type Calendar =
  | "gregorian"
  | "buddhist"
  | "coptic"
  | "ethiopic"
  | "ethiopic-amete-alem"
  | "hebrew"
  | "indian"
  | "islamic"
  | "islamic-umm-al-qura"
  | "islamic-civil"
  | "islamic-tabular"
  | "iso8601"
  | "japanese"
  | "persian";
export type TemperatureUnit = "celsius" | "fahrenheit";

const rtl = new Set(["ar", "he", "fa", "ur", "yi", "ps", "sd", "ug", "dv", "ku"]);
const euro = new Set("AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" "));
const currencies: Readonly<Record<string, string>> = {
  US: "USD",
  CA: "CAD",
  GB: "GBP",
  MX: "MXN",
  BR: "BRL",
  AR: "ARS",
  CL: "CLP",
  CO: "COP",
  PE: "PEN",
  AU: "AUD",
  NZ: "NZD",
  CH: "CHF",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  PL: "PLN",
  GT: "GTQ",
  CR: "CRC",
  EC: "USD",
  SV: "USD",
  PA: "PAB",
  DO: "DOP",
  HN: "HNL",
  NI: "NIO",
  BO: "BOB",
  PY: "PYG",
  UY: "UYU",
};
const twelveHour = new Set(["US", "CA", "MX", "AU", "NZ", "IN", "PH", "CO", "EG", "SA", "PK"]);
const imperial = new Set(["US", "LR", "MM"]);
const fahrenheit = new Set(["US", "BS", "BZ", "KY", "PW", "LR"]);
const commaDecimal = new Set([
  "de",
  "fr",
  "es",
  "it",
  "pt",
  "nl",
  "sv",
  "fi",
  "da",
  "nb",
  "pl",
  "tr",
  "ru",
]);

function locale(): Locale {
  const device = nativeDeviceDescription();
  const [language = "en", region = ""] = (device.locale ?? "en_US").split(/[_-]/);
  const languageCode = language.toLowerCase();
  const countryCode = (region || device.country || "US").toUpperCase();
  return Object.freeze({
    languageCode,
    countryCode,
    languageTag: `${languageCode}-${countryCode}`,
    isRTL: rtl.has(languageCode),
  });
}

/** The device's locale; Roku has exactly one. */
export function getLocales(): Locale[] {
  return [locale()];
}
export function getCountry(): string {
  return nativeDeviceDescription().country?.toUpperCase() ?? locale().countryCode;
}
export function getCurrencies(): string[] {
  const country = getCountry();
  const currency = euro.has(country) ? "EUR" : currencies[country];
  return currency ? [currency] : [];
}
export function getNumberFormatSettings(): NumberFormatSettings {
  const { languageCode, countryCode } = locale();
  if (languageCode === "fr") return { decimalSeparator: ",", groupingSeparator: " " };
  if (languageCode === "es" && countryCode === "MX")
    return { decimalSeparator: ".", groupingSeparator: "," };
  return commaDecimal.has(languageCode)
    ? { decimalSeparator: ",", groupingSeparator: "." }
    : { decimalSeparator: ".", groupingSeparator: "," };
}
export const getCalendar = (): Calendar => "gregorian";
export const getTemperatureUnit = (): TemperatureUnit =>
  fahrenheit.has(getCountry()) ? "fahrenheit" : "celsius";
/** The device's time zone; `Etc/UTC` before the device reports it. */
export const getTimeZone = (): string => nativeTimeZone() ?? "Etc/UTC";
export const uses24HourClock = (): boolean => !twelveHour.has(getCountry());
export const usesMetricSystem = (): boolean => !imperial.has(getCountry());
/** Roku sets the clock from the network; neither is a user choice. */
export const usesAutoDateAndTime = (): boolean => true;
export const usesAutoTimeZone = (): boolean | undefined => undefined;

/** The first of `languageTags` that matches the device locale, by full tag, then by language. */
export function findBestLanguageTag<T extends string>(
  languageTags: readonly T[],
): { languageTag: T; isRTL: boolean } | undefined {
  const current = locale();
  const exact = languageTags.find((tag) => tag.toLowerCase() === current.languageTag.toLowerCase());
  if (exact) return { languageTag: exact, isRTL: current.isRTL };
  const partial = languageTags.find(
    (tag) => tag.split(/[-_]/)[0].toLowerCase() === current.languageCode,
  );
  return partial ? { languageTag: partial, isRTL: current.isRTL } : undefined;
}

/** Roku has no per-app language settings screen, so this resolves and opens nothing. */
export function openAppLanguageSettings(): Promise<void> {
  degraded(
    "C03_LOCALIZE_SETTINGS",
    "Roku has no per-app language settings; openAppLanguageSettings opens nothing.",
  );
  return Promise.resolve();
}

const Localize = Object.freeze({
  getLocales,
  getCountry,
  getCurrencies,
  getNumberFormatSettings,
  getCalendar,
  getTemperatureUnit,
  getTimeZone,
  uses24HourClock,
  usesMetricSystem,
  usesAutoDateAndTime,
  usesAutoTimeZone,
  findBestLanguageTag,
  openAppLanguageSettings,
});
export default Localize;

export * from "../compatibility/localize";

export function useLocalize() {
  return Localize;
}
