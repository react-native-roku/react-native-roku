import { afterEach, expect, it, vi } from "vitest";
import { createPortableIntl } from "./portableIntl";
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
