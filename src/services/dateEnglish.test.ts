import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { formatEnglishDate } from "./dateEnglish";

const warnings = developmentWarnings();
const midnight = new Date("2024-02-29T00:04:05.067Z");
const evening = new Date("2026-12-08T23:58:59.980Z");
const beforeCommonEra = new Date("0000-01-01T03:02:01Z");

const calendarFields: Intl.DateTimeFormatOptions[] = [
  { weekday: "short", year: "2-digit" },
  { weekday: "long", year: "numeric" },
  { weekday: "narrow", day: "2-digit", year: "numeric" },
  { year: "2-digit", day: "numeric" },
  { year: "numeric", day: "2-digit" },
  { day: "numeric" },
  { month: "2-digit" },
  { month: "numeric", year: "2-digit" },
  { month: "long", year: "numeric", weekday: "short" },
  { month: "narrow", weekday: "long" },
  { month: "numeric", weekday: "short" },
  { month: "short", day: "numeric" },
  { month: "2-digit", day: "2-digit", year: "2-digit", weekday: "long" },
  { month: "long", day: "numeric", year: "numeric" },
];

it.each(calendarFields)("formats calendar fields %j without native Intl", (fields) => {
  const options = { timeZone: "UTC", ...fields };
  for (const date of [midnight, evening, beforeCommonEra]) {
    expect(formatEnglishDate(date, "en-US", options, undefined)).toBe(
      date.toLocaleDateString("en-US", options),
    );
  }
  expect(warnings.count("C23_TIME_ZONE")).toBe(0);
});

const clockFields: Intl.DateTimeFormatOptions[] = [
  { minute: "numeric" },
  { second: "numeric" },
  { minute: "numeric", second: "numeric", fractionalSecondDigits: 2 },
  { fractionalSecondDigits: 3 },
  { hour: "numeric", hour12: true },
  { hour: "2-digit", minute: "2-digit", hour12: false },
  { hour: "2-digit", second: "numeric", hourCycle: "h23" },
  { hour: "numeric", second: "numeric", hourCycle: "h12" },
  { hour: "numeric", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 1 },
  { weekday: "short", hour: "numeric", minute: "2-digit" },
  { weekday: "long", hour: "numeric" },
  { weekday: "short", hour: "numeric", second: "numeric", hour12: false },
  { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" },
];

it.each(clockFields)("formats clock fields %j without native Intl", (fields) => {
  const options = { timeZone: "UTC", ...fields };
  for (const date of [midnight, evening]) {
    expect(formatEnglishDate(date, "en", options, undefined)).toBe(
      date.toLocaleString("en", options),
    );
  }
});

it.each(["full", "long", "medium", "short"] as const)(
  "honors the %s date and time styles with midnight hour-cycle rollover",
  (style) => {
    for (const hourCycle of ["h11", "h12", "h23", "h24"] as const) {
      const options = { timeZone: "UTC", dateStyle: style, timeStyle: style, hourCycle };
      expect(formatEnglishDate(midnight, ["fr", "en-US"], options, "America/New_York")).toBe(
        midnight.toLocaleString("en-US", options),
      );
    }
  },
);

it("uses the English locale extension, with explicit options taking precedence", () => {
  const locale = "en-US-u-hc-h23";
  const time = { timeStyle: "short", timeZone: "UTC" } as const;
  expect(formatEnglishDate(midnight, locale, time, undefined)).toBe("00:04");
  expect(formatEnglishDate(midnight, locale, { ...time, hour12: true }, undefined)).toBe(
    "12:04 AM",
  );
  expect(formatEnglishDate(midnight, ["en-US-u-hc-h24"], time, undefined)).toBe("24:04");
  expect(formatEnglishDate(midnight, ["en-US-u-hc-h11"], time, undefined)).toBe("0:04 AM");
  expect(warnings.count("C23_TIME_ZONE")).toBe(0);
});

it("uses local English for unsupported preferences and warns once", () => {
  const fields = { hour: "numeric", minute: "2-digit" } as const;
  const expected = evening.toLocaleTimeString("en-US", fields);
  expect(formatEnglishDate(evening, [], fields, null)).toBe(expected);
  expect(formatEnglishDate(evening, "ko-KR", { ...fields, timeZone: "UTC" }, null)).toBe(expected);
  expect(
    formatEnglishDate(evening, undefined, { ...fields, timeZone: "Asia/Tokyo" }, "America/Chicago"),
  ).toBe(expected);
  expect(formatEnglishDate(evening, "en", { ...fields, calendar: "buddhist" }, null)).toBe(
    expected,
  );
  expect(formatEnglishDate(evening, "en", { ...fields, numberingSystem: "arab" }, null)).toBe(
    expected,
  );
  expect(warnings.count("C23_TIME_ZONE")).toBe(1);
});

it("formats standard UTC zone labels and local signed offsets", () => {
  const utc = { timeZone: "UTC" } as const;
  expect(formatEnglishDate(midnight, "en", { ...utc, timeZoneName: "short" }, null)).toBe("UTC");
  expect(formatEnglishDate(midnight, "en", { ...utc, timeZoneName: "longOffset" }, null)).toBe(
    "GMT",
  );
  expect(formatEnglishDate(midnight, "en", { ...utc, timeZoneName: "long" }, null)).toBe(
    "Coordinated Universal Time",
  );
  const date = new Date(midnight);
  date.getTimezoneOffset = () => -330;
  expect(formatEnglishDate(date, "en", { timeZoneName: "shortOffset" }, null)).toBe("GMT+5:30");
  date.getTimezoneOffset = () => 240;
  expect(formatEnglishDate(date, "en", { timeZoneName: "shortOffset" }, null)).toBe("GMT-4");
  expect(formatEnglishDate(date, "en", { timeZoneName: "longOffset" }, null)).toBe("GMT-04:00");
});

it.each([
  ["en_US", {}, RangeError],
  [null, {}, TypeError],
  [[42], {}, TypeError],
  ["en", { year: Symbol() }, TypeError],
  ["en", { month: "tiny" }, RangeError],
  ["en", { hourCycle: "h13" }, RangeError],
  ["en", { timeZone: Symbol() }, TypeError],
  ["en", { timeZone: "+25:00" }, RangeError],
  ["en", { fractionalSecondDigits: 0 }, RangeError],
  ["en", { fractionalSecondDigits: 4 }, RangeError],
  ["en", { dateStyle: "long", day: "numeric" }, TypeError],
  ["en", { timeStyle: "short", fractionalSecondDigits: 1 }, TypeError],
] as const)("rejects invalid locales or options %#", (locales, options, error) => {
  expect(() =>
    formatEnglishDate(
      midnight,
      locales as Intl.LocalesArgument,
      options as Intl.DateTimeFormatOptions,
      undefined,
    ),
  ).toThrow(error);
  expect(warnings.count("C23_TIME_ZONE")).toBe(0);
});
