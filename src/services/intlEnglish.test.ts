import { expect, it } from "vitest";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";

const program = build({
  entryPoints: [new URL("./intlEnglish.ts", import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: "neutral",
  format: "iife",
  globalName: "RuntimeIntl",
  target: "es2020",
}).then((result) => result.outputFiles[0].text);

it("preserves working native Intl constructors and system time zone", async () => {
  const code = await program;
  const result = runInNewContext(
    `const before={number:Intl.NumberFormat,date:Intl.DateTimeFormat,collator:Intl.Collator,zone:new Intl.DateTimeFormat().resolvedOptions().timeZone};${code};const configured=RuntimeIntl.configureIntlTimeZone("US/Eastern");[Intl.NumberFormat===before.number,Intl.DateTimeFormat===before.date,Intl.Collator===before.collator,configured.source,new Intl.DateTimeFormat().resolvedOptions().timeZone===before.zone];`,
  );
  expect(Array.from(result)).toEqual([true, true, true, "native", true]);
});

it.each(["English first", "French first"])(
  "keeps app-installed French formatters with %s",
  async (order) => {
    const english = 'import { configureIntlTimeZone } from "./intlEnglish";';
    const french = `
    import "@formatjs/intl-numberformat/polyfill.js";
    import "@formatjs/intl-numberformat/locale-data/fr.js";
    import "@formatjs/intl-datetimeformat/polyfill.js";
    import "@formatjs/intl-datetimeformat/locale-data/fr.js";
  `;
    const imports = order === "English first" ? english + french : french + english;
    const { outputFiles } = await build({
      stdin: {
        contents:
          imports +
          `
        configureIntlTimeZone("Europe/Paris");
        globalThis.formatted = ["en", "fr"].map(locale => [
          new Intl.NumberFormat(locale).format(1234.5),
          new Intl.DateTimeFormat(locale, { month: "long" }).format(new Date("2026-07-14T12:00:00Z")),
        ]);
      `,
        resolveDir: new URL(".", import.meta.url).pathname,
      },
      bundle: true,
      write: false,
      platform: "neutral",
      format: "iife",
      target: "es2020",
    });
    const actual = runInNewContext(
      `delete Intl.NumberFormat; delete Intl.DateTimeFormat; ${outputFiles[0].text}; JSON.stringify(globalThis.formatted);`,
    );
    expect(JSON.parse(actual)).toEqual([
      ["1,234.5", "July"],
      ["1 234,5", "juillet"],
    ]);
  },
);

it("the opt-in English profile upgrades the portable formatters and sets the actual named zone", async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
      import { createPortableIntl } from "./portableIntl";
      globalThis.Intl = createPortableIntl("America/New_York");
      const compact = Intl.DateTimeFormat;
      const optional = require("./intlEnglish");
      const zone = optional.configureIntlTimeZone("Europe/Paris");
      globalThis.result = [Intl.DateTimeFormat !== compact, zone.timeZone,
        new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(0),
        new Intl.ListFormat("en").format(["a", "b"])];`,
      resolveDir: new URL(".", import.meta.url).pathname,
    },
    bundle: true,
    write: false,
    platform: "neutral",
    format: "iife",
    target: "es2020",
  });
  const result = runInNewContext(outputFiles[0].text + ";globalThis.result");
  expect(Array.from(result)).toEqual([true, "Europe/Paris", "01:00", "a and b"]);
});

it("does not decode fallback collation tables when native Intl already works", async () => {
  const code = await program;
  const decoded = runInNewContext(`let largeDecodes=0;const parse=JSON.parse;
    JSON.parse=function(value,...args){if(typeof value==="string"&&value.length>100000)largeDecodes++;return parse(value,...args);};
    ${code};largeDecodes;`);
  expect(decoded).toBe(0);
});

it("loads the missing collator on first use and reuses its constructor", async () => {
  const code = await program;
  const observed = runInNewContext(`delete Intl.Collator;
    let largeDecodes=0;
    const parse=JSON.parse;
    JSON.parse=function(value,...args){if(typeof value==="string"&&value.length>100000)largeDecodes++;return parse(value,...args);};
    ${code};
    const pending=Object.getOwnPropertyDescriptor(Intl,"Collator");
    const before=largeDecodes;
    const Constructor=Intl.Collator;
    const after=largeDecodes;
    const english=new Constructor("en",{numeric:true,sensitivity:"base"});
    const swedish=new Constructor("sv");
    const resolved=Object.getOwnPropertyDescriptor(Intl,"Collator");
    ({ deferred:typeof pending?.get==="function", before, firstLoad:after>before,
      cached:Intl.Collator===Constructor&&largeDecodes===after,
      descriptor:resolved.value===Constructor&&resolved.configurable&&resolved.writable&&!resolved.enumerable,
      numeric:["item10","item2","item1"].sort(english.compare).join(","),
      accent:english.compare("café","cafe")===0,
      swedish:["ö","å","z","a","ä"].sort(swedish.compare).join(",") });`);
  expect(observed).toEqual({
    deferred: true,
    before: 0,
    firstLoad: true,
    cached: true,
    descriptor: true,
    numeric: "item1,item2,item10",
    accent: true,
    swedish: "a,z,å,ä,ö",
  });
});

it("fills a missing Intl runtime with actual number, calendar, collation and observed-zone behavior", async () => {
  const code = await program;
  const result = runInNewContext(`globalThis.Intl=undefined;${code};
    let missing=false;try{RuntimeIntl.configureIntlTimeZone();}catch(e){missing=e.code==="C23_TIME_ZONE";}
    const configured=RuntimeIntl.configureIntlTimeZone("US/Eastern");
    const zones=Intl.DateTimeFormat.tzData;
    const lazyBeforeFormatting=["America/New_York","Europe/Paris"].every(zone=>typeof Object.getOwnPropertyDescriptor(zones,zone).get==="function");
    const clock=d=>new Intl.DateTimeFormat("en-US",{hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(d));
    const before=new Intl.DateTimeFormat().resolvedOptions().timeZone;
    let rejected=false;try{RuntimeIntl.configureIntlTimeZone("invalid/time-zone");}catch(e){rejected=e instanceof RangeError;}
    const decodedAfterFormatting=clock(0)&&"value" in Object.getOwnPropertyDescriptor(zones,"America/New_York")&&typeof Object.getOwnPropertyDescriptor(zones,"Europe/Paris").get==="function";
    [missing,configured.source,configured.timeZone,lazyBeforeFormatting,decodedAfterFormatting,Object.keys(zones).length>200,new Intl.NumberFormat("en-US",{maximumFractionDigits:1}).format(1234.5),new Intl.NumberFormat("en",{style:"currency",currency:"USD"}).format(12.5),new Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:1}).format(12500),new Intl.DateTimeFormat("en",{month:"long",timeZone:"UTC"}).format(new Date("2026-11-06T12:00:00Z")),new Intl.Collator("en",{numeric:true,sensitivity:"base"}).compare("item2","item10")<0,clock("2026-03-08T06:59:00Z"),clock("2026-03-08T07:01:00Z"),new Date("2026-03-08T07:01:00Z").toLocaleTimeString("en-US",{hour:"2-digit",minute:"2-digit",hourCycle:"h23"}),rejected,new Intl.DateTimeFormat().resolvedOptions().timeZone===before];`);
  expect(Array.from(result)).toEqual([
    true,
    "polyfill",
    "America/New_York",
    true,
    true,
    true,
    "1,234.5",
    "$12.50",
    "12.5K",
    "November",
    true,
    "01:59",
    "03:01",
    "03:01",
    true,
    true,
  ]);
}, 15000);

it("follows the observed device time zone and stops when released", async () => {
  const code = await program;
  const result = runInNewContext(`globalThis.Intl=undefined;${code};
    let zone="US/Eastern";const listeners=new Set();
    const system={getSnapshot:()=>({timeZone:zone}),subscribe:(listener)=>{listeners.add(listener);return()=>listeners.delete(listener);}};
    const release=RuntimeIntl.bindIntlTimeZone(system);
    const first=new Intl.DateTimeFormat().resolvedOptions().timeZone;
    zone="Europe/Paris";for(const listener of listeners)listener({type:"appState"});
    const ignored=new Intl.DateTimeFormat().resolvedOptions().timeZone;
    for(const listener of listeners)listener({type:"timeZone"});
    const followed=new Intl.DateTimeFormat().resolvedOptions().timeZone;
    release();
    let missing=false;try{RuntimeIntl.bindIntlTimeZone({getSnapshot:()=>({}),subscribe:()=>()=>{}});}catch(e){missing=e.code==="C23_TIME_ZONE";}
    [first,ignored,followed,listeners.size,missing];`);
  expect(Array.from(result)).toEqual([
    "America/New_York",
    "America/New_York",
    "Europe/Paris",
    0,
    true,
  ]);
}, 15000);

it("accepts a missing system on a host that keeps its native zone", async () => {
  const code = await program;
  const result = runInNewContext(`${code};typeof RuntimeIntl.bindIntlTimeZone(undefined);`);
  expect(result).toBe("function");
});
