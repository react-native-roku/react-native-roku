import {
  getCurrencies,
  getLocales as getLocalizeLocales,
  getNumberFormatSettings,
  getTemperatureUnit,
  getTimeZone,
  uses24HourClock,
  usesMetricSystem,
  getCountry,
} from "./localize";

/**
 * `expo-localization` on Roku: one locale and one calendar from the device's
 * `currentLocale`, country and time zone, with the same conventions as the
 * `react-native-localize` adapter.
 */
export interface Locale {
  languageTag: string;
  languageCode: string | null;
  languageScriptCode: string | null;
  regionCode: string | null;
  languageRegionCode: string | null;
  currencyCode: string | null;
  currencySymbol: string | null;
  languageCurrencyCode: string | null;
  languageCurrencySymbol: string | null;
  decimalSeparator: string | null;
  digitGroupingSeparator: string | null;
  textDirection: "ltr" | "rtl" | null;
  measurementSystem: "metric" | "us" | "uk" | null;
  temperatureUnit: "celsius" | "fahrenheit" | null;
}
export enum Weekday {
  SUNDAY = 1,
  MONDAY = 2,
  TUESDAY = 3,
  WEDNESDAY = 4,
  THURSDAY = 5,
  FRIDAY = 6,
  SATURDAY = 7,
}
export enum CalendarIdentifier {
  GREGORIAN = "gregory",
}
export interface Calendar {
  calendar: CalendarIdentifier | null;
  uses24hourClock: boolean | null;
  firstWeekday: Weekday | null;
  timeZone: string | null;
}

const symbols: Readonly<Record<string, string>> = {
  USD: "$",
  CAD: "$",
  MXN: "$",
  AUD: "$",
  NZD: "$",
  ARS: "$",
  CLP: "$",
  COP: "$",
  EUR: "€",
  GBP: "£",
  BRL: "R$",
  CHF: "CHF",
  SEK: "kr",
  NOK: "kr",
  DKK: "kr",
  PLN: "zł",
  PEN: "S/",
};
const sundayFirst = new Set(["US", "CA", "MX", "BR", "JP", "IL", "PH", "CO", "PE", "AR"]);

export function getLocales(): Locale[] {
  const locale = getLocalizeLocales()[0];
  const currency = getCurrencies()[0] ?? null;
  const format = getNumberFormatSettings();
  const country = locale.countryCode;
  return [
    {
      languageTag: locale.languageTag,
      languageCode: locale.languageCode,
      languageScriptCode: null,
      regionCode: country,
      languageRegionCode: country,
      currencyCode: currency,
      currencySymbol: currency ? (symbols[currency] ?? currency) : null,
      languageCurrencyCode: currency,
      languageCurrencySymbol: currency ? (symbols[currency] ?? currency) : null,
      decimalSeparator: format.decimalSeparator,
      digitGroupingSeparator: format.groupingSeparator,
      textDirection: locale.isRTL ? "rtl" : "ltr",
      measurementSystem: usesMetricSystem() ? "metric" : "us",
      temperatureUnit: getTemperatureUnit(),
    },
  ];
}
export function getCalendars(): Calendar[] {
  return [
    {
      calendar: CalendarIdentifier.GREGORIAN,
      uses24hourClock: uses24HourClock(),
      firstWeekday: sundayFirst.has(getCountry()) ? Weekday.SUNDAY : Weekday.MONDAY,
      timeZone: getTimeZone(),
    },
  ];
}
let locales: { key: string; value: Locale[] } | undefined;
let calendars: { key: string; value: Calendar[] } | undefined;
const factsKey = () => `${getLocalizeLocales()[0].languageTag}|${getTimeZone()}`;
/** The same array while the device's locale and time zone stay the same, as in expo-localization. */
export function useLocales(): Locale[] {
  const key = factsKey();
  if (locales?.key !== key) locales = { key, value: getLocales() };
  return locales.value;
}
export function useCalendars(): Calendar[] {
  const key = factsKey();
  if (calendars?.key !== key) calendars = { key, value: getCalendars() };
  return calendars.value;
}
