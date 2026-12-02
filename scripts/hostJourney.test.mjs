import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { journeyTiming, sendTimedKey, timedKeyBridge, timedSelectClock } from "./journeyTiming.mjs";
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
      let confirmed, longTimer, longFired = false, repeats = 0;
      return {whenCommitted:()=>Promise.resolve(),async dispose(){},remote({key,phase,selectTiming}){
        if(phase==="repeat" && key==="select") repeats++;
        if(phase==="down" && key==="select") {
          selectTiming?.confirm(ms=>{confirmed=ms;});
          if(!scene.publishFocusTable) {
            // The stock KeyHandler queues key-up while application JS is occupied.
            longTimer = setTimeout(()=>{longFired=true;}, 160);
            setTimeout(()=>{const end=Date.now()+230; while(Date.now()<end) {}}, 0);
          }
        }
        if(phase==="up" && key==="select") {
          clearTimeout(longTimer);
          if(longFired) throw Error("physical release delivered after a later JS timer");
          if(scene.publishFocusTable) {
            const elapsed=selectTiming?.elapsedMs;
            if(!((elapsed===50 && confirmed===undefined) || (elapsed===300 && confirmed>0) || (elapsed===720 && confirmed>0 && repeats===0)))
              throw Error("wrong physical Select duration or while-down confirmation");
          }
          focus(detail,"Play");
        }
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
    for (const mode of [
      {},
      { deviceTiming: journeyTiming() },
      { deviceTiming: journeyTiming(), focusEngine: true },
      { deviceTiming: journeyTiming({ keyHoldMs: 300, renderLatencyMs: 2 }), focusEngine: true },
      {
        deviceTiming: journeyTiming({ keyHoldMs: 720, renderLatencyMs: 2, repeatMode: "edges" }),
        focusEngine: true,
      },
    ]) {
      await buildRenderHarness(consumer, harness, {
        config: {
          hostStorage: {
            schema: "react-native-roku-host-storage/v1",
            entries: [{ section: "preferences", key: "profile", value: "cached" }],
          },
          ...mode,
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

test("device-timed spatial keys follow the installed candidate's classic handler", async () => {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const consumer = realpathSync(mkdtempSync(join(tmpdir(), "north-star-candidate-")));
  try {
    const candidate = join(consumer, "node_modules/react-native-roku");
    mkdirSync(candidate, { recursive: true });
    symlinkSync(join(repo, "src"), join(candidate, "src"), "dir");
    symlinkSync(join(repo, "node_modules"), join(candidate, "node_modules"), "dir");
    const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
    manifest.exports["./sdk-host"] = "./sdk-host.mjs";
    writeFileSync(join(candidate, "package.json"), JSON.stringify(manifest));

    const generated = join(consumer, ".roku/src/generated");
    mkdirSync(generated, { recursive: true });
    writeFileSync(
      join(generated, "fontAssets.ts"),
      'export const fontAssets={Inter:"pkg:/fonts/inter.ttf"};',
    );
    const harness = join(generated, "harness.mjs");
    const application = join(generated, "application.mjs");
    writeFileSync(
      application,
      [
        'const observe = selector => console.log("RNR_LAB_FOCUS", JSON.stringify({mode:"spatial-navigation",focus:{selector}}));',
        "export function mountApplication({scene}) {",
        '  scene.insert(scene.root, scene.create("group"));',
        '  observe("first");',
        "  return {whenCommitted: async () => {}, dispose: async () => {}, remote({key,phase}) {",
        '    if (key==="right" && phase==="down") observe("second");',
        "    return true;",
        "  }};",
        "}",
      ].join("\n"),
    );
    for (const claim of [false, true]) {
      writeFileSync(
        join(candidate, "sdk-host.mjs"),
        'import { KeyHandler } from "@roku-sdk/components";\n' +
          "export const createRokuHost = () => KeyHandler({handleAllKeys:true" +
          (claim ? ",gainFocus:true" : "") +
          "});\n",
      );
      await buildRenderHarness(consumer, harness, {
        config: {
          deviceTiming: journeyTiming({ renderLatencyMs: 1 }),
          labFocus: "spatial-navigation",
          viewport: { width: 1920, height: 1080 },
          fonts: { defaultFamily: "Inter" },
        },
        journeys: {
          schema: "react-native-roku-journeys/v1",
          journeys: {
            explore: {
              start: "first",
              steps: [{ key: "Right", expect: "second", timeoutMs: 250 }],
            },
          },
        },
      });
      const result = renderApplication(consumer, { application, harness }, [consumer]);
      assert.equal(result.status, "ok", JSON.stringify(result));
      const [journey] = result.journeys;
      assert.equal(journey.status, claim ? "passed" : "failed", JSON.stringify(journey));
      assert.equal(journey.steps[0].before, "first");
      assert.equal(journey.steps[0].observed, claim ? "second" : "first");
    }
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});

test("a timed journey sends no key before its own cold-start guard is satisfied", async () => {
  const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const consumer = realpathSync(mkdtempSync(join(tmpdir(), "north-star-start-")));
  try {
    mkdirSync(join(consumer, "node_modules"));
    symlinkSync(repo, join(consumer, "node_modules/react-native-roku"), "dir");
    const dir = join(consumer, ".roku/src/generated");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "fontAssets.ts"),
      'export const fontAssets={Inter:"pkg:/fonts/inter.ttf"};',
    );
    const application = join(dir, "application.mjs");
    const harness = join(dir, "harness.mjs");
    writeFileSync(
      application,
      [
        "export function mountApplication({scene}) {",
        '  const poster=scene.create("group"), detail=scene.create("group");',
        '  for(const [node,id] of [[poster,"poster"],[detail,"detail"]]) {',
        '    scene.set(node,"id",id);scene.insert(scene.root,node);',
        "  }",
        '  const focus = node => scene.set(node,"gainFocus",true);',
        "  setTimeout(() => focus(poster), 1000);",
        "  return {whenCommitted:async()=>{},dispose:async()=>{},remote({key,phase}) {",
        '    if (key==="select" && phase==="up") focus(detail);',
        '    if (key==="back" && phase==="down") focus(poster);',
        "    return true;",
        "  }};",
        "}",
      ].join("\n"),
    );
    const open = {
      start: "poster",
      steps: [
        { key: "Select", expect: "detail" },
        { key: "Back", expect: "poster" },
      ],
    };
    const journeys = {
      schema: "react-native-roku-journeys/v1",
      journeys: { immediate: open, cold: { ...open, startTimeoutMs: 3000 } },
    };
    for (const [timed, name, expected] of [
      [false, "immediate", "passed"],
      [true, "immediate", "failed"],
      [true, "cold", "passed"],
    ]) {
      await buildRenderHarness(consumer, harness, {
        config: {
          ...(timed && { deviceTiming: journeyTiming() }),
          viewport: { width: 1920, height: 1080 },
          fonts: { defaultFamily: "Inter" },
          journeyNames: [name],
        },
        journeys,
      });
      const result = renderApplication(consumer, { application, harness }, [consumer]);
      assert.equal(result.status, "ok", JSON.stringify(result));
      const [journey] = result.journeys;
      assert.equal(journey.status, expected, JSON.stringify(journey));
      assert.deepEqual(
        journey.steps.map(({ observed }) => observed),
        expected === "passed" ? ["detail", "poster"] : [],
      );
    }
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
});

test("a timed tap has no repeats and a held remote key follows its physical cadence", async () => {
  async function phases(keyHoldMs, profile = {}) {
    let ms = 0;
    const seen = [];
    await sendTimedKey(
      (press) => seen.push([ms, press]),
      journeyTiming({ keyHoldMs, firstRepeatMs: 400, repeatMs: 90, ...profile }),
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
  assert.deepEqual(await phases(1409, { repeatMode: "edges" }), [
    [0, true],
    [1409, false],
  ]);
  assert.throws(() => journeyTiming({ repeatMode: "sometimes" }), /repeatMode/);
  assert.throws(() => journeyTiming({ repeatMs: 0 }), /repeatMs/);
  assert.throws(() => journeyTiming({ unknownMs: 30 }), /Unknown device timing/);
});

test("busy JS cannot stretch the physical duration of a timed Select", async () => {
  let now = 0;
  const received = [];
  await sendTimedKey(
    (press, elapsedMs) => received.push({ press, elapsedMs, receivedAt: now }),
    journeyTiming({ keyHoldMs: 50 }),
    async () => {
      now += 650;
    },
    () => now,
  );
  assert.deepEqual(received, [
    { press: true, elapsedMs: 0, receivedAt: 0 },
    { press: false, elapsedMs: 50, receivedAt: 650 },
  ]);
});

test("overdue key reports drain in native order before a later timer", () => {
  let now = 0;
  const delivered = [];
  const timers = [];
  const bridge = timedKeyBridge(
    (event) => delivered.push(event),
    (work, ms) => timers.push({ work, ms }),
    () => now,
  );
  bridge("down", 100);
  assert.equal(timers[0].ms, 100);
  now = 650; // Neither the original bridge timer nor the JS long-press timer has run.
  bridge("up", 165);
  assert.deepEqual(delivered, ["down", "up"]);
  timers[0].work();
  assert.deepEqual(delivered, ["down", "up"]);
});

test("Select confirmation requires the original press to remain physically down", () => {
  let ms = 0;
  const clock = timedSelectClock(700, () => ms);
  assert.deepEqual(clock.edge(true, 0), { selectserial: 1, heldms: 0 });
  ms = 450;
  assert.deepEqual(clock.edge(true, 450), { selectserial: 1, heldms: 450 });
  assert.deepEqual(clock.confirm(1), { confirmedselect: 1, heldms: 450 });
  ms = 950; // JS has not processed key-up yet.
  assert.equal(clock.confirm(1), undefined);
  assert.deepEqual(clock.edge(false, 700), { selectserial: 1, heldms: 700 });
  assert.equal(clock.confirm(1), undefined);
  assert.deepEqual(clock.edge(true, 0), { selectserial: 2, heldms: 0 });
  assert.equal(clock.confirm(1), undefined);
  assert.deepEqual(clock.confirm(2), { confirmedselect: 2, heldms: 0 });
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
