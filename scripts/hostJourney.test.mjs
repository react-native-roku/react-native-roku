import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { journeyTiming, sendTimedKey } from "./journeyTiming.mjs";
import { hostStorage } from "./hostStorage.mjs";
import { buildRenderHarness, renderApplication } from "./hostRender.mjs";

test("the recording host resolves packaged inline fonts and replays the same named focus journey", async () => {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const consumer = realpathSync(mkdtempSync(join(tmpdir(), "north-star-journey-")));
  try {
    mkdirSync(join(consumer, "node_modules"));
    symlinkSync(repo, join(consumer, "node_modules/react-native-roku"), "dir");
    const dir = join(consumer, ".roku/src/generated");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "font.ttf"), "fixture");
    writeFileSync(
      join(dir, "fontAssets.ts"),
      'import font from "./font.ttf"; export const fontAssets={Inter:font};',
    );
    const application = join(dir, "application.mjs"),
      harness = join(dir, "harness.mjs");
    writeFileSync(
      application,
      `export function mountApplication({scene,viewport,labFocus,text,services}) {
      if(viewport.width!==1920 || labFocus!=="native" || text.fontAsset({})!=="pkg:/fonts/font.ttf") throw Error("incorrect host context");
      if(services.storage.sync.read("preferences","profile")!=="cached") throw Error("missing host fixture");
      const card=scene.create("group"), detail=scene.create("group");
      for(const [id,node] of [["native-card",card],["native-detail",detail]]) { scene.set(node,"id",id); scene.insert(scene.root,node); }
      const focus=(node,selector)=>{scene.set(node,"gainFocus",true); console.log("RNR_LAB_FOCUS",JSON.stringify({mode:"native",focus:{id:node.fields.id,selector}}));};
      focus(card,"Poster");
      return {whenCommitted:()=>Promise.resolve(),async dispose(){},remote({key,phase}){
        if(phase==="down" && key==="select") focus(detail,"Play");
        if(phase==="down" && key==="back") focus(card,"Poster");
        return true;
      }};
    }`,
    );
    const journeys = {
      schema: "react-native-roku-journeys/v1",
      journeys: {
        other: { start: "Different profile", steps: [{ key: "Right", expect: "unused" }] },
        open: {
          start: "Poster",
          steps: [
            { key: "Select", expect: "Play" },
            { key: "Back", expect: "Poster" },
          ],
        },
        guarded: { start: "Unrelated", steps: [{ key: "Select", expect: "Play" }] },
      },
    };
    for (const deviceTiming of [undefined, journeyTiming()]) {
      await buildRenderHarness(consumer, harness, {
        config: {
          hostStorage: {
            schema: "react-native-roku-host-storage/v1",
            entries: [{ section: "preferences", key: "profile", value: "cached" }],
          },
          deviceTiming,
          journeyNames: ["open", "guarded"],
          viewport: { width: 1920, height: 1080 },
          fonts: { defaultFamily: "Inter" },
          labFocus: "native",
        },
        journeys,
      });
      const result = renderApplication(consumer, { application, harness }, [consumer]);
      assert.equal(result.status, "ok", JSON.stringify(result));
      assert.deepEqual(
        result.journeys.map((j) => j.status),
        ["passed", "failed"],
      );
      assert.deepEqual(
        result.journeys[0].steps.map((s) => [s.before, s.observed]),
        [
          ["Poster", "Play"],
          ["Play", "Poster"],
        ],
      );
      assert.deepEqual(result.journeys[1].steps, []);
    }
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});

test("a timed tap has no repeats and a held remote key follows its physical cadence", async () => {
  async function phases(keyHoldMs) {
    let ms = 0;
    const seen = [];
    await sendTimedKey(
      (press) => seen.push([ms, press]),
      journeyTiming({ keyHoldMs, firstRepeatMs: 400, repeatMs: 90 }),
      async (delay) => {
        ms += delay;
      },
      () => ms,
    );
    return seen;
  }
  assert.deepEqual(await phases(50), [
    [0, true],
    [50, false],
  ]);
  assert.deepEqual(await phases(580), [
    [0, true],
    [400, true],
    [490, true],
    [580, false],
  ]);
  assert.throws(() => journeyTiming({ repeatMs: 0 }), /repeatMs/);
  assert.throws(() => journeyTiming({ unknownMs: 30 }), /Unknown device timing/);
});

test("cached storage is fresh at each mount and does not share mutations or accept duplicate keys", () => {
  const entry = {
    section: "preferences",
    key: "cache",
    json: { timestamp: { $mountTimeMs: true }, data: ["Sample"] },
  };
  const fixture = { schema: "react-native-roku-host-storage/v1", entries: [entry] };
  const one = hostStorage(fixture, 100);
  assert.equal(JSON.parse(one.get("preferences").get("cache")).timestamp, 100);
  one.get("preferences").set("cache", "changed");
  assert.equal(
    JSON.parse(hostStorage(fixture, 200).get("preferences").get("cache")).timestamp,
    200,
  );
  assert.equal(hostStorage().size, 0);
  assert.throws(() => hostStorage({ ...fixture, entries: [entry, entry] }), /Duplicate/);
  assert.throws(
    () => hostStorage({ ...fixture, entries: [{ ...entry, value: "raw" }] }),
    /one JSON value/,
  );
});
