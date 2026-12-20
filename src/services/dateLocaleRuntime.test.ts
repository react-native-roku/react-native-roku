import { build } from "esbuild";
import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";

const methods = ["toLocaleDateString", "toLocaleTimeString", "toLocaleString"] as const;
let program: string;

beforeAll(async () => {
  const bundle = await build({
    entryPoints: [new URL("./dateLocaleRuntime.ts", import.meta.url).pathname],
    bundle: true,
    write: false,
    platform: "neutral",
    format: "iife",
    globalName: "DateRuntime",
    define: { __DEV__: "true" },
  });
  program = bundle.outputFiles[0].text;
});

function installFallback(
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
  stubResult = "dateFormat not implemented",
) {
  const warn = vi.fn();
  const context = createContext({ console: { warn }, methods, zone, stubResult });
  runInContext(
    `
    globalThis.Intl = undefined;
    const stub = () => stubResult;
    for (const method of methods) Date.prototype[method] = stub;
    ${program}
    const first = DateRuntime.installRokuDateFormatting(() => zone);
    const last = DateRuntime.installRokuDateFormatting(() => zone);
    const format = (method, value, locales, options) => new Date(value)[method](locales, options);
    `,
    context,
  );
  return { context, format: runInContext("format", context) as typeof formatInNode, warn };
}

function formatInNode(
  method: (typeof methods)[number],
  value: number,
  locales?: Intl.LocalesArgument,
  options?: Intl.DateTimeFormatOptions,
) {
  return new Date(value)[method](locales, options);
}

it("keeps the host Date lease through overlapping hosts without installing Intl", () => {
  const { context, format } = installFallback();
  expect(runInContext("typeof Intl", context)).toBe("undefined");
  const stamp = Date.parse("2026-12-08T15:05:06Z");
  runInContext("first()", context);
  expect(
    format("toLocaleDateString", stamp, [], { timeZone: "UTC", month: "short", day: "numeric" }),
  ).toBe("Dec 8");
  expect(runInContext("typeof Intl", context)).toBe("undefined");
  runInContext("last()", context);
  expect(runInContext("methods.every((method) => Date.prototype[method] === stub)", context)).toBe(
    true,
  );
});

it("replaces the NUL-terminated Date stub observed on Roku", () => {
  const { format } = installFallback("UTC", "dateFormat not implemented\0");
  const stamp = Date.UTC(2026, 0, 15, 2, 4, 5);
  const settings = { timeZone: "UTC" };
  for (const method of methods) {
    expect(format(method, stamp, "en-US", settings)).toBe(
      formatInNode(method, stamp, "en-US", settings),
    );
  }
});

it("matches Node's en-US component options across dates, widths and hour cycles", () => {
  const { format } = installFallback();
  const dates = [
    Date.UTC(2026, 0, 4, 0, 4, 5),
    Date.UTC(2026, 11, 8, 12, 5, 6),
    Date.UTC(2024, 1, 29, 23, 58, 59),
    Date.parse("0005-05-09T01:02:03Z"),
    Date.parse("0000-01-01T00:00:00Z"),
    ...Array.from({ length: 60 }, (_, index) =>
      Date.UTC(
        1970 + index,
        index % 12,
        (index % 27) + 1,
        index % 24,
        index % 59,
        (3 * index) % 59,
      ),
    ),
  ];
  const dateOptions: Intl.DateTimeFormatOptions[] = [
    {},
    { weekday: "long" },
    { year: "numeric" },
    { month: "short", day: "numeric" },
    { weekday: "short", year: "2-digit" },
    { weekday: "narrow", day: "2-digit" },
    { weekday: "short", month: "narrow" },
    { weekday: "long", month: "2-digit" },
    { year: "2-digit", month: "long", day: "2-digit" },
    { year: "numeric", day: "2-digit" },
    { year: "2-digit", day: "numeric" },
    { weekday: "long", year: "numeric", month: "long", day: "numeric" },
    { weekday: "narrow", year: "2-digit", month: "2-digit", day: "2-digit" },
  ];
  const timeOptions: Intl.DateTimeFormatOptions[] = [
    {},
    { hour: "numeric" },
    { hour: "2-digit", minute: "2-digit" },
    { hour: "numeric", minute: "numeric", second: "numeric" },
    { minute: "numeric", second: "2-digit" },
    { minute: "2-digit" },
    { second: "2-digit" },
    { hour: "numeric", second: "numeric" },
    { hour: "2-digit", second: "2-digit" },
  ];
  const cycles: Intl.DateTimeFormatOptions[] = [
    {},
    { hour12: true, hourCycle: "h23" },
    { hour12: false, hourCycle: "h11" },
    { hourCycle: "h11" },
    { hourCycle: "h12" },
    { hourCycle: "h23" },
    { hourCycle: "h24" },
  ];
  const differences = new Map<string, { stamp: number; actual: string; expected: string }>();
  for (const [method, options] of [
    ["toLocaleDateString", dateOptions],
    ["toLocaleTimeString", timeOptions],
    [
      "toLocaleString",
      dateOptions.flatMap((date) => timeOptions.map((time) => ({ ...date, ...time }))),
    ],
  ] as const) {
    for (const fields of options) {
      for (const cycle of cycles) {
        const settings = { ...fields, ...cycle, timeZone: "UTC" };
        // Run the full cross product at dates with single-digit and rollover fields,
        // then use the long sample for the common date, clock and guide options.
        const sample =
          method === "toLocaleString" && Object.keys(fields).length > 2 ? dates.slice(0, 5) : dates;
        for (const stamp of sample) {
          const expected = formatInNode(method, stamp, "en-US", settings);
          const actual = format(method, stamp, "en-US", settings);
          if (actual !== expected) {
            const key = JSON.stringify({ method, settings });
            if (!differences.has(key)) differences.set(key, { stamp, actual, expected });
          }
        }
      }
    }
  }
  expect([...differences].slice(0, 35)).toEqual([]);
}, 20_000);

it("matches Node's en-US Date styles and default methods", () => {
  const { format } = installFallback();
  const styles = ["full", "long", "medium", "short"] as const;
  const cycles = [undefined, "h11", "h12", "h23", "h24"] as const;
  const stamp = Date.UTC(2024, 1, 29, 0, 4, 5);
  for (const method of methods) {
    expect(format(method, stamp)).toBe(formatInNode(method, stamp));
    for (const dateStyle of [undefined, ...styles]) {
      if (dateStyle && method === "toLocaleTimeString") continue;
      for (const timeStyle of [undefined, ...styles]) {
        if (timeStyle && method === "toLocaleDateString") continue;
        for (const hourCycle of cycles) {
          const options = { dateStyle, timeStyle, hourCycle, timeZone: "UTC" };
          expect(format(method, stamp, "en-US", options), JSON.stringify(options)).toBe(
            formatInNode(method, stamp, "en-US", options),
          );
        }
      }
    }
  }
});

it("uses local getters for the device zone and warns once when falling back to local English", () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { format, warn } = installFallback(zone);
  const clock = { hour: "numeric", minute: "2-digit" } as const;
  for (const stamp of [Date.UTC(2026, 0, 15, 2, 4, 5), Date.UTC(2026, 6, 15, 2, 4, 5)]) {
    const local = formatInNode("toLocaleTimeString", stamp, "en-US", clock);
    const otherZone = zone === "Asia/Tokyo" ? "Europe/Paris" : "Asia/Tokyo";
    expect(format("toLocaleTimeString", stamp, [], clock)).toBe(local);
    expect(format("toLocaleTimeString", stamp, "en-US", { ...clock, timeZone: zone })).toBe(local);
    expect(format("toLocaleTimeString", stamp, "en-US", { ...clock, timeZone: otherZone })).toBe(
      local,
    );
    expect(format("toLocaleTimeString", stamp, "fr-FR", { ...clock, timeZone: "UTC" })).toBe(local);
  }
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    "C23_TIME_ZONE",
    expect.stringContaining("react-native-roku/intl/en"),
  );
});

it("treats UTC aliases as UTC and warns when a regional English date uses US order", () => {
  const { format, warn } = installFallback();
  const stamp = Date.UTC(2026, 0, 15, 2, 4, 5);
  const expected = formatInNode("toLocaleString", stamp, "en-US", { timeZone: "UTC" });
  for (const timeZone of ["GMT", "Etc/UTC", "Etc/GMT", "etc/gmt"]) {
    expect(format("toLocaleString", stamp, "en-US", { timeZone })).toBe(expected);
  }
  expect(warn).not.toHaveBeenCalled();
  for (const locale of ["en-GB", "en-AU", "en-Latn-NZ"]) {
    expect(format("toLocaleString", stamp, locale, { timeZone: "Etc/UTC" })).toBe(expected);
  }
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    "C23_TIME_ZONE",
    expect.stringContaining("react-native-roku/intl/en"),
  );
});

it("uses an app's Intl when it becomes available", () => {
  const { context, format, warn } = installFallback();
  const stamp = Date.parse("2026-12-08T15:05:06Z");
  const locales = ["fr-FR"];
  const settings = { dateStyle: "full", timeZone: "Europe/Paris" } as const;
  Object.assign(context, { Intl });
  expect(format("toLocaleDateString", stamp, locales, settings)).toBe(
    formatInNode("toLocaleDateString", stamp, locales, settings),
  );
  expect(warn).not.toHaveBeenCalled();
});

it("preserves invalid dates and the option and receiver errors", () => {
  const { context } = installFallback();
  const errors = runInContext(
    `
    [
      () => new Date(0).toLocaleString(null),
      () => new Date(0).toLocaleString("en_US"),
      () => new Date(0).toLocaleDateString([], null),
      () => new Date(0).toLocaleDateString([], { timeStyle: "short" }),
      () => new Date(0).toLocaleTimeString([], { dateStyle: "short" }),
      () => new Date(0).toLocaleString([], { dateStyle: "full", year: "numeric" }),
      () => new Date(0).toLocaleString([], { hourCycle: "13" }),
      () => new Date(0).toLocaleString([], { month: "tiny" }),
      () => new Date(0).toLocaleString([], { timeZone: "@@" }),
      () => Date.prototype.toLocaleString.call({}),
      () => new Date(NaN).toLocaleString(null, null),
    ].map((call) => {
      try { return call(); } catch (error) { return error.name; }
    }).join(",")
  `,
    context,
  );
  expect(errors).toBe(
    "TypeError,RangeError,TypeError,TypeError,TypeError,TypeError,RangeError,RangeError,RangeError,TypeError,Invalid Date",
  );
});
