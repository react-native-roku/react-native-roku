import { afterEach, expect, it, vi } from "vitest";
import { createPortableIntl, needsPortableIntl } from "./portableIntl";
import { installWebRuntime } from "./installWebRuntime";
import { resetDevWarnings } from "../host/degrade";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetDevWarnings();
});

const portable = (zone = "America/New_York") => createPortableIntl(zone) as unknown as typeof Intl;

it.each([
  ["NumberFormat", (intl: typeof Intl) => new intl.NumberFormat("en").format(1234.5), "1,234.5"],
  ["PluralRules", (intl: typeof Intl) => new intl.PluralRules("en").select(2), "other"],
  [
    "Collator",
    (intl: typeof Intl) => new intl.Collator("en", { numeric: true }).compare("9", "10"),
    -1,
  ],
  [
    "RelativeTimeFormat",
    (intl: typeof Intl) => new intl.RelativeTimeFormat("en").format(-2, "day"),
    "2 days ago",
  ],
  [
    "ListFormat",
    (intl: typeof Intl) => new intl.ListFormat("en").format(["a", "b", "c"]),
    "a, b, and c",
  ],
] as const)(
  "allows a global-only availability guard before calling %s",
  (_name, format, expected) => {
    const intl = portable();
    expect(typeof intl !== "undefined" ? format(intl) : "unavailable").toBe(expected);
  },
);

it("offers date parts, locale negotiation and a callable constructor", () => {
  const intl = portable();
  const stamp = Date.UTC(2026, 0, 2, 1, 23);
  const format = intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  expect(format.formatToParts(stamp)).toEqual([
    { type: "month", value: "Jan" },
    { type: "literal", value: " " },
    { type: "day", value: "2" },
    { type: "literal", value: ", " },
    { type: "year", value: "2026" },
  ]);
  expect(intl.DateTimeFormat.supportedLocalesOf(["de-DE", "en-us", "en-GB"])).toEqual([
    "en-US",
    "en-GB",
  ]);
  const constructors: { supportedLocalesOf(locales: string[]): string[] }[] = [
    intl.NumberFormat,
    intl.Collator,
    intl.RelativeTimeFormat,
    intl.PluralRules,
    intl.ListFormat,
  ];
  for (const constructor of constructors) {
    expect(constructor.supportedLocalesOf(["en", "fr"])).toEqual(["en"]);
  }
});

it("uses an honest zone when an alternate IANA zone is unavailable", () => {
  const intl = portable();
  const stamp = Date.UTC(2026, 0, 1, 0, 15);
  const settings = {
    timeZone: "Europe/Paris",
    timeZoneName: "short" as const,
    hour: "numeric" as const,
    minute: "2-digit" as const,
  };
  const format = new intl.DateTimeFormat("en-US", settings);
  expect(format.resolvedOptions().timeZone).toBe("UTC");
  expect(format.format(stamp)).toBe(
    new intl.DateTimeFormat("en-US", { ...settings, timeZone: "UTC" }).format(stamp),
  );
});

it("keeps an existing constructor and allows a polyfill that installs only missing properties", () => {
  const existing = { DateTimeFormat: Intl.DateTimeFormat };
  const target: Record<string, unknown> = { Intl: existing };
  const release = installWebRuntime(undefined, target, "America/New_York");
  try {
    const intl = target.Intl as typeof Intl;
    expect(intl.DateTimeFormat).toBe(Intl.DateTimeFormat);
    expect(new intl.NumberFormat().format(1234)).toBe("1,234");
    if (!("ListFormat" in intl))
      Object.defineProperty(intl, "ListFormat", { value: Intl.ListFormat });
    expect(intl.ListFormat).toBe(Intl.ListFormat);
  } finally {
    release();
  }
  expect((target.Intl as typeof Intl).DateTimeFormat).toBe(Intl.DateTimeFormat);
  expect((target.Intl as typeof Intl).ListFormat).toBe(Intl.ListFormat);
});

it("reports the compact formatting profile only once in development", () => {
  vi.stubGlobal("__DEV__", true);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  const intl = portable();
  new intl.NumberFormat().format(1);
  new intl.Collator().compare("a", "b");
  intl.DateTimeFormat("en", { timeZone: "Europe/Paris" }).format(0);
  expect(warning).toHaveBeenCalledExactlyOnceWith(
    "C23_TIME_ZONE",
    expect.stringContaining("compact US English"),
  );
});

it("formats a guide date range, collapses matching labels and rejects inverted dates", () => {
  const formatter = new (portable().DateTimeFormat)("en", {
    timeZone: "Etc/GMT",
    month: "short",
    day: "numeric",
  });
  const first = Date.UTC(2026, 0, 2, 1);
  const next = Date.UTC(2026, 0, 3, 1);
  expect(formatter.resolvedOptions()).toMatchObject({
    locale: "en-US",
    calendar: "gregory",
    timeZone: "UTC",
  });
  expect(formatter.formatRange(new Date(first), next)).toBe("Jan 2 – Jan 3");
  expect(formatter.formatRange(first, first + 60_000)).toBe("Jan 2");
  expect(() => formatter.formatRange(next, first)).toThrow(RangeError);
  expect(() => formatter.formatToParts(new Date(NaN))).toThrow(RangeError);
});

it("exposes numeric parts for percentages, signed amounts and an exact large integer", () => {
  const intl = portable();
  const percent = new intl.NumberFormat("en", {
    style: "percent",
    signDisplay: "exceptZero",
    maximumFractionDigits: 1,
  });
  expect(percent.formatToParts(0.125)).toEqual([
    { type: "plusSign", value: "+" },
    { type: "integer", value: "12" },
    { type: "decimal", value: "." },
    { type: "fraction", value: "5" },
    { type: "percentSign", value: "%" },
  ]);
  expect(percent.format(-0)).toBe("0%");
  expect(percent.resolvedOptions()).toMatchObject({
    style: "percent",
    locale: "en-US",
    numberingSystem: "latn",
    maximumFractionDigits: 1,
  });
  expect(
    new intl.NumberFormat("en", {
      style: "currency",
      currency: "USD",
      currencyDisplay: "code",
    }).format(-12.5),
  ).toBe("-USD\u00a012.50");
  expect(new intl.NumberFormat("en").format(9_007_199_254_740_993n)).toBe("9,007,199,254,740,993");
  expect(
    new intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
      1_500_000,
    ),
  ).toBe("1.5M");
  expect(
    () => new intl.NumberFormat("en", { minimumFractionDigits: 3, maximumFractionDigits: 2 }),
  ).toThrow(RangeError);
});

it("selects the expected English plural and ordinal categories", () => {
  const intl = portable();
  const cardinal = new intl.PluralRules("en", { maximumFractionDigits: 1 });
  expect(cardinal.select(0.99)).toBe("one");
  expect(cardinal.select(1.1)).toBe("other");
  const range = cardinal as typeof cardinal & { selectRange(start: number, end: number): string };
  expect(range.selectRange(1, 2)).toBe("other");
  const ordinal = new intl.PluralRules("en", { type: "ordinal" });
  const positions = [1, 2, 3, 4, 11, 12, 13, 21, Infinity];
  expect(positions.map(ordinal.select)).toEqual([
    "one",
    "two",
    "few",
    "other",
    "other",
    "other",
    "other",
    "one",
    "other",
  ]);
  expect(ordinal.resolvedOptions()).toMatchObject({
    locale: "en-US",
    type: "ordinal",
    pluralCategories: ["few", "one", "two", "other"],
  });
});

it("sorts catalog labels with case, punctuation and numeric options", () => {
  const intl = portable();
  const collator = new intl.Collator("en", {
    numeric: true,
    sensitivity: "base",
    ignorePunctuation: true,
  });
  expect(["Épisode 10", "Episode 1", "Episode 02"].sort(collator.compare)).toEqual([
    "Episode 1",
    "Episode 02",
    "Épisode 10",
  ]);
  expect(collator.compare("Épisode-2", "episode 2")).toBe(0);
  expect(new intl.Collator("en", { sensitivity: "variant" }).compare("a", "A")).not.toBe(0);
  expect(collator.resolvedOptions()).toMatchObject({
    locale: "en-US",
    numeric: true,
    sensitivity: "base",
    ignorePunctuation: true,
  });
});

it("formats relative calendar labels and preserves numbers for custom rendering", () => {
  const intl = portable();
  const calendar = new intl.RelativeTimeFormat("en", { numeric: "auto" });
  expect(calendar.format(-1, "day")).toBe("yesterday");
  expect(calendar.format(0, "seconds")).toBe("now");
  expect(calendar.format(1, "week")).toBe("next week");
  expect(calendar.formatToParts(12.5, "hours")).toEqual([
    { type: "literal", value: "in " },
    { type: "integer", value: "12", unit: "hour" },
    { type: "decimal", value: ".", unit: "hour" },
    { type: "fraction", value: "5", unit: "hour" },
    { type: "literal", value: " hours" },
  ]);
  expect(calendar.resolvedOptions()).toMatchObject({ numeric: "auto", locale: "en-US" });
  expect(() => calendar.format(NaN, "day")).toThrow(RangeError);
});

it("creates localized list parts from iterables and rejects non-string elements", () => {
  const intl = portable();
  const formatter = new intl.ListFormat("en", { type: "disjunction" });
  expect(formatter.formatToParts(new Set(["HD", "4K", "HDR"]))).toEqual([
    { type: "element", value: "HD" },
    { type: "literal", value: ", " },
    { type: "element", value: "4K" },
    { type: "literal", value: ", or " },
    { type: "element", value: "HDR" },
  ]);
  expect(formatter.format([])).toBe("");
  expect(formatter.resolvedOptions()).toMatchObject({ type: "disjunction", locale: "en-US" });
  expect(new intl.ListFormat("en", { type: "unit", style: "narrow" }).format(["2h", "14m"])).toBe(
    "2h 14m",
  );
  expect(() => formatter.format(["HD", 4] as string[])).toThrow(TypeError);
});

it("fills missing Intl constructors without replacing native metadata or immutable properties", () => {
  const native = {
    DateTimeFormat: Intl.DateTimeFormat,
    getCanonicalLocales: Intl.getCanonicalLocales,
  };
  Object.defineProperty(native, "NumberFormat", { value: undefined });
  const intl = createPortableIntl(null, native) as unknown as typeof Intl;
  expect(needsPortableIntl(null)).toBe(true);
  expect(needsPortableIntl(native)).toBe(true);
  expect(needsPortableIntl(Intl)).toBe(false);
  expect(intl.DateTimeFormat).toBe(Intl.DateTimeFormat);
  expect(intl.getCanonicalLocales(["en-us"])).toEqual(["en-US"]);
  expect(intl.NumberFormat).toBeUndefined();
  expect("RelativeTimeFormat" in intl).toBe(false);
  expect(new intl.RelativeTimeFormat().format(2, "day")).toBe("in 2 days");
});
