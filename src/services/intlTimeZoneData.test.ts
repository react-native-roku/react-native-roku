import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { DateTimeFormat } from "@formatjs/intl-datetimeformat";
import { expect, it } from "vitest";

import { lazyTimeZoneData, type PackedTimeZoneData } from "./intlTimeZoneData";

const require = createRequire(import.meta.url);

function packed(module: string): PackedTimeZoneData {
  let data: PackedTimeZoneData | undefined;
  runInNewContext(readFileSync(require.resolve(module), "utf8"), {
    Intl: { DateTimeFormat: { __addTZData: (value: PackedTimeZoneData) => (data = value) } },
  });
  if (!data) throw Error("No time-zone data in " + module);
  return data;
}

it("decodes every golden zone exactly as FormatJS does", () => {
  const data = packed("@formatjs/intl-datetimeformat/add-golden-tz.js");
  const upstream = DateTimeFormat as typeof DateTimeFormat & {
    __addTZData(data: PackedTimeZoneData): void;
    tzData: Record<string, unknown>;
  };
  upstream.__addTZData(data);
  const lazy = lazyTimeZoneData(data);
  expect(Object.keys(lazy)).toEqual(Object.keys(upstream.tzData));
  expect(Object.keys(lazy).length).toBeGreaterThan(200);
  for (const zone of Object.keys(lazy)) expect(lazy[zone], zone).toEqual(upstream.tzData[zone]);
});

it("decodes a zone only when it is read, then keeps the decoded value", () => {
  const lazy = lazyTimeZoneData(packed("@formatjs/intl-datetimeformat/add-golden-tz.js"));
  const pending = (zone: string) => typeof Object.getOwnPropertyDescriptor(lazy, zone)?.get;
  expect(pending("America/New_York")).toBe("function");
  const first = lazy["America/New_York"];
  expect(first.length).toBeGreaterThan(100);
  expect(Object.getOwnPropertyDescriptor(lazy, "America/New_York")).toMatchObject({
    value: first,
    enumerable: true,
    writable: true,
  });
  expect(lazy["America/New_York"]).toBe(first);
  expect(pending("Europe/Paris")).toBe("function");
  lazy["Europe/Paris"] = [];
  expect(lazy["Europe/Paris"]).toEqual([]);
});

it("keeps zones without transitions and the last of duplicate names", () => {
  const lazy = lazyTimeZoneData({
    abbrvs: "UTC|EST|EDT",
    offsets: "0|-9c0|-7s0",
    zones: ["Etc/UTC", "Test/Zone|,0,0,0", "Test/Zone|,1,1,0|1a,2,2,1"],
  });
  expect(lazy["Etc/UTC"]).toEqual([]);
  expect(lazy["Test/Zone"]).toEqual([
    [-Infinity, "EST", parseInt("-9c0", 36), false],
    [parseInt("1a", 36), "EDT", parseInt("-7s0", 36), true],
  ]);
});
