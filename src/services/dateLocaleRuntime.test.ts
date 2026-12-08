import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

it("loads English formatting lazily and follows the observed zone when Intl is absent", async () => {
  const bundled = await build({
    entryPoints: [new URL("./dateLocaleRuntime.ts", import.meta.url).pathname],
    bundle: true,
    write: false,
    platform: "neutral",
    format: "iife",
    globalName: "DateRuntime",
  });
  const observed = runInNewContext(`
    globalThis.Intl = undefined;
    const stub = () => "dateFormat not implemented";
    for (const method of ["toLocaleDateString", "toLocaleTimeString", "toLocaleString"])
      Date.prototype[method] = stub;
    ${bundled.outputFiles[0].text}
    let zone = "US/Eastern";
    const first = DateRuntime.installRokuDateFormatting(() => zone);
    const last = DateRuntime.installRokuDateFormatting(() => zone);
    const loadedAtInstall = typeof Intl;
    const stamp = new Date("2026-12-08T15:05:06Z");
    const clock = { hour: "numeric", minute: "2-digit" };
    const local = stamp.toLocaleTimeString([], clock);
    first();
    zone = "Europe/Paris";
    const followed = stamp.toLocaleTimeString([], clock);
    const explicit = stamp.toLocaleTimeString([], { ...clock, timeZone: "UTC" });
    const heading = stamp.toLocaleDateString([], { month: "short", day: "numeric" });
    const weekday = stamp.toLocaleDateString([], { weekday: "long" });
    const invalid = new Date(NaN).toLocaleString();
    let incompatible = false;
    try { stamp.toLocaleDateString([], { timeStyle: "short" }); }
    catch (error) { incompatible = error instanceof TypeError; }
    last();
    const restored = Date.prototype.toLocaleDateString === stub &&
      Date.prototype.toLocaleTimeString === stub && Date.prototype.toLocaleString === stub;
    JSON.stringify({ loadedAtInstall, local, followed, explicit, heading, weekday, invalid, incompatible, restored });
  `);
  const result = JSON.parse(observed);
  for (const key of ["local", "followed", "explicit"])
    result[key] = result[key].replace(/\s/g, " ");
  expect(result).toEqual({
    loadedAtInstall: "undefined",
    local: "10:05 AM",
    followed: "4:05 PM",
    explicit: "3:05 PM",
    heading: "Dec 8",
    weekday: "Tuesday",
    invalid: "Invalid Date",
    incompatible: true,
    restored: true,
  });
});
