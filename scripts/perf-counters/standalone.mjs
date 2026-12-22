import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { mock } from "node:test";
import { setImmediate } from "node:timers/promises";
import {
  assertRendererProbes,
  createCounters,
  engineTolerances,
  instrumentRenderer,
  journeyTolerances,
  standaloneTolerances,
} from "./counters.mjs";
import { engineSchema, journeySchema, standaloneSchema, verifyReport } from "./report.mjs";
import { nativeRasterCosts } from "./native-raster.mjs";
import { startJsCalls } from "./js-calls.mjs";
import { createPayloadMeter } from "./payload-bytes.mjs";
import {
  createReplyGate,
  journeyTickMs,
  referenceJourneyPhases,
  referenceJourneys,
} from "./reference-journeys.mjs";

const root = resolve(import.meta.dirname, "../..");
const title = "player-like-title";

function routerJourney(name, fixture, openIndex) {
  const { journeys } = JSON.parse(readFileSync(join(root, "examples", name, "journeys.json")));
  const journey = Object.values(journeys)[0];
  const approach = journey.steps.slice(0, openIndex - 1);
  const [move, open, back] = journey.steps.slice(openIndex - 1, openIndex + 2);
  const step = ({ key, expect }, label) => ({ label, key, expect });
  return {
    fixture,
    start: journey.start,
    steps: [
      ...approach.map((edge) => step(edge)),
      step(move, "focus-move"),
      step(open, "first-open"),
      step(back, "back"),
      step(open, "warm-open"),
      step(back, "warm-back"),
    ],
  };
}

const workloads = {
  "tv-reference": {
    fixture: "tv-reference/src/App.tsx",
    start: "profile:0",
    steps: [
      { key: "Select", expect: "card:0:0", advance: 500, label: "enter-home" },
      { key: "Right", expect: "card:0:1", label: "focus-move" },
      { key: "Select", expect: "detail:play", advance: 950, label: "first-open" },
      { key: "Back", expect: "card:0:1", label: "back" },
      { key: "Select", expect: "detail:play", advance: 950, label: "warm-open" },
      { key: "Back", expect: "card:0:1", label: "warm-back" },
    ],
  },
  "router-stack": routerJourney("router-stack", null, 1),
  "native-stack": routerJourney("native-stack", "native-stack/App.tsx", 4),
  [title]: {
    fixture: "title-counter/App.tsx",
    start: "card-0-0",
    steps: [
      { key: "Down", expect: "card-1-0", label: "focus-move" },
      { key: "Select", expect: "title-play", label: "first-open" },
      { key: "Back", expect: "card-1-0", label: "back" },
      { key: "Select", expect: "title-play", label: "warm-open" },
      { key: "Back", expect: "card-1-0", label: "warm-back" },
    ],
  },
};

const js = (path) => JSON.stringify(path);
const load = (runtime, file) => import(pathToFileURL(join(runtime, file)).href);

function probe(source, pattern, count, instrument) {
  const matches = [...source.matchAll(pattern)];
  assert.equal(matches.length, count, `Host counter probe moved: ${pattern}`);
  return source.replace(pattern, instrument);
}

function instrumentPlannedWork(source, file) {
  const add = (name) => `globalThis.__RNR_HOST_COUNTERS__.add("${name}")`;
  if (file === "fieldWalk") {
    source = probe(
      source,
      /paintedParent: Affine = parentWorld,\s*\) => \{/g,
      1,
      (match) => `${match}\n${add("nodeVisits")};`,
    );
    return probe(
      source,
      /const relocate = \(entry: SceneTreeElement[^\n]*=> \{/g,
      1,
      (match) => `${match}\n${add("nodeVisits")};`,
    );
  }
  source = probe(
    source,
    /flexLayoutStatistics\.measures\+\+;/g,
    1,
    (match) => `${match}\n${add("textMeasures")};`,
  );
  return probe(
    source,
    /(?:boundary|this\.root!)\.node(?=\.calculateLayout\()/g,
    2,
    (match) => `(${add("yogaCalculations")}, ${match})`,
  );
}

function instrumentPreparation(source, file) {
  const event = (operation) => `globalThis.__RNR_HOST_COUNTERS__.${operation}();`;
  if (file === "renderer/SceneRoot.ts")
    return probe(
      source,
      /const generation = \+\+state\.generation;/g,
      1,
      (match) => match + "\nif (reactCommit) " + event("reactCommit"),
    );
  for (const [pattern, operation] of [
    [/begin\(tree:[^\n]+\{/g, "startPreparation"],
    [/commit\(tree:[^\n]+\{/g, "applyPreparation"],
    [/invalidate\(\): void \{/g, "discardPreparation"],
  ])
    source = probe(source, pattern, 1, (match) => match + "\n" + event(operation));
  return source;
}

async function bundle(
  runtime,
  directory,
  name,
  workload,
  engine,
  extended,
  journeys,
  payloadResolution,
) {
  const [{ buildRokuReactModules }, { rokuPlugin }, { rokuBuildProfile }] = await Promise.all(
    ["build/frontend.mjs", "build/esbuild.mjs", "build/environment.mjs"].map((file) =>
      load(runtime, file),
    ),
  );
  // Archived benchmarks exercise the historical adapters to keep their baselines comparable.
  const { libraryNativeModules } = await load(runtime, "build/libraryNativeModules.mjs");
  const library = { ...libraryNativeModules(runtime), legacyAdapters: true };
  const fixtureRoot = join(root, "examples", name);
  let application = workload.fixture && join(root, "examples", workload.fixture);
  let routerNavigation;
  if (!application) {
    const { routerAppSource, routerNavigationSource } = await load(
      runtime,
      "legacy/expoRoutes.mjs",
    );
    application = join(directory, "router-app.js");
    routerNavigation = join(directory, "router-navigation.js");
    writeFileSync(application, routerAppSource(join(fixtureRoot, "app")));
    writeFileSync(routerNavigation, routerNavigationSource(runtime));
  }
  const entry = join(directory, name + ".entry.ts");
  const output = join(directory, name + ".mjs");
  const source = (file) => js(join(runtime, "src", file));
  writeFileSync(
    entry,
    [
      'import {createElement} from "react";',
      `import {mountApplication} from ${source("application/mountApplication.ts")};`,
      `import {RoutedSceneGraph} from ${source("testing/FocusRouterModel.ts")};`,
      `import {RokuKeySession} from ${source("services/RokuKeySession.ts")};`,
      `import {routeOf} from ${source("scene/focusRouterEvent.ts")};`,
      `import {FontResources} from ${source("layout/FontResources.ts")};`,
      `import {TextRasterCache} from ${source("graphics/TextRasterCache.ts")};`,
      "export {RoutedSceneGraph,RokuKeySession,routeOf,FontResources,TextRasterCache};",
      ...(payloadResolution
        ? [`export {resolveUiResolution} from ${source("scene/uiResolution.ts")};`]
        : []),
      ...(journeys
        ? [
            `export { delays as journeyDataDelays } from ${js(join(root, "examples/tv-reference/src/data.ts"))};`,
          ]
        : []),
      "export function mount(context) {",
      "  return mountApplication(context, { errorScreen: false, webRuntime: 'host', createContent() {",
      `    return { element: createElement(require(${js(application)}).default) };`,
      "  }});",
      "}",
    ].join("\n"),
  );
  const installed = new Set();
  const direct = engine === "direct";
  // Use the packaged image loader to measure the pkg:/ URIs sent by the device.
  const images =
    payloadResolution &&
    (await load(runtime, "build/assets.cjs")).createRokuImageAssets({
      root: join(root, "examples/tv-reference"),
      generatedDirectory: join(directory, name + "-images"),
    });
  const probes = direct
    ? { "react-native/root/focusTable.ts": ["focusTableRebuilds"] }
    : {
        "react-native/createNativeRoot.ts": extended ? ["commits"] : ["commits", "layoutEntries"],
        "react-native/root/focusTable.ts": ["focusTableRebuilds"],
      };
  const preparationFiles =
    journeys && !direct ? ["renderer/SceneRoot.ts", "react-native/root/textRasters.ts"] : [];
  const result = await buildRokuReactModules(
    {
      absWorkingDir: runtime,
      entryPoints: [entry],
      outfile: output,
      bundle: true,
      format: "esm",
      platform: "node",
      jsx: "automatic",
      tsconfig: join(runtime, "tsconfig.json"),
      loader: { ".png": "dataurl" },
      nodePaths: [join(runtime, "node_modules")],
      define: {
        ...rokuBuildProfile().defines,
        __RNR_STARTUP_TRACE__: "true",
        __RNR_EXPERIMENT_DIRECT_COMMIT__: String(direct),
        __RNR_HOST_COMMIT_COUNTERS__: String(extended),
      },
      plugins: [
        ...(images ? [images.esbuildPlugin()] : []),
        {
          name: "host-counter-probes",
          setup(build) {
            build.onLoad(
              {
                filter:
                  /(?:createNativeRoot|focusTable|fieldWalk|flexLayout|SceneRoot|textRasters)\.ts$/,
              },
              ({ path }) => {
                const file = relative(join(runtime, "src"), path).split(sep).join("/");
                const names = probes[file];
                const workFile =
                  !direct &&
                  extended &&
                  (file === "react-native/root/fieldWalk.ts" || file === "layout/flexLayout.ts");
                const preparationFile = preparationFiles.includes(file);
                if (!names && !workFile && !preparationFile) return;
                let contents = readFileSync(path, "utf8");
                if (workFile) {
                  installed.add(file);
                  contents = instrumentPlannedWork(contents, basename(file, ".ts"));
                }
                if (preparationFile) {
                  installed.add(file);
                  contents = instrumentPreparation(contents, file);
                }
                if (names) contents = instrumentRenderer(contents, names, installed);
                if (!direct && extended && names?.includes("commits"))
                  contents = contents.replace(
                    'globalThis.__RNR_HOST_COUNTERS__.add("commits");',
                    "globalThis.__RNR_HOST_COUNTERS__.recordCommit();",
                  );
                return { loader: "ts", contents };
              },
            );
          },
        },
        rokuPlugin({ root: runtime, generatedDirectory: directory, routerNavigation, library }),
      ],
    },
    { partition: false },
  );
  if (!extended) assertRendererProbes(installed);
  else {
    const expected = [...Object.values(probes).flat(), ...preparationFiles];
    if (!direct) expected.push("react-native/root/fieldWalk.ts", "layout/flexLayout.ts");
    else if (
      !Object.keys(result.metafile.inputs).some((file) =>
        /src[/\\]react-native[/\\]root[/\\]focusTable\.ts$/.test(file),
      )
    )
      expected.pop();
    assert.deepEqual([...installed].sort(), expected.sort(), "Missing extended host counter probe");
  }
  return output;
}

function host(api, counters, useRouter, nativeCosts, replies, payloadMeter, payloadResolution) {
  let application;
  const errors = [];
  const keys = new api.RokuKeySession();
  const dispatch = (key, press, route) =>
    keys.handle(key, press, (event) => application.remote(event), route);
  const scene = counters.scene(
    new api.RoutedSceneGraph((event) => dispatch(event.key, event.press, api.routeOf(event))),
  );
  if (useRouter) scene.router.focusLost();
  else scene.publishFocusTable = undefined;
  const scenePort = payloadMeter ? payloadMeter.scene(scene) : scene;
  const display =
    payloadResolution && api.resolveUiResolution(payloadResolution, payloadResolution).resolution;
  // Same synchronous metrics as the host proxy, with SDK-style retained font
  // readiness as in the single-Down replay. No machine fonts are consulted.
  const text = new api.FontResources(
    scenePort,
    {
      async ready() {
        if (replies) await replies.wait();
      },
      metrics(ref) {
        const size = scene.nodes.get(ref.id).fields.size;
        return { lineHeight: size * 1.2, width: (value) => Array.from(value).length * size * 0.52 };
      },
    },
    { defaultFamily: "Inter", assets: { Inter: "pkg:/fonts/fixture.ttf" } },
  );
  if (display) text.displayScale = display.scale;
  text.preparedFieldFont = (style) => text.readyFont(style);
  text.readRetainedFontLineHeight = (ref) => text.retainedLineHeight(ref);
  const textRaster = counters.raster(
    new api.TextRasterCache(
      {
        async draw(specs, name) {
          counters.add(
            "nativeRasterFontInterfaceChecks",
            specs.length * nativeCosts.interfacesPerRun,
          );
          counters.add("nativeDrawReplyCalls", nativeCosts.eventCallsPerReply);
          const uri = "tmp:/" + name;
          return replies ? replies.wait(uri) : uri;
        },
        async write(name) {
          const uri = "tmp:/" + name;
          return replies ? replies.wait(uri) : uri;
        },
        async delete() {},
        dispose() {},
      },
      undefined,
      payloadResolution,
    ),
  );
  const focused = (expected) =>
    application.input.focusedID === expected && scene.router.physical?.fields.id === expected;
  const turn = async (ms) => {
    scene.router.flush();
    mock.timers.tick(ms);
    await setImmediate();
    assert.deepEqual(errors, []);
  };
  return {
    mount() {
      application = api.mount({
        scene: scenePort,
        text,
        textRaster,
        viewport: { width: 1920, height: 1080 },
        ...(display && display.scale !== 1 && { uiResolution: display }),
        graphics: {
          effects: true,
          cornerMasks: ["top-left", "top-right", "bottom-left", "bottom-right"],
          ...(display && { textureBounds: payloadResolution }),
        },
        onError(error) {
          errors.push(error);
        },
      });
    },
    async settle() {
      // Count across native observations and React work scheduled by them.
      // Quiet turns bound the queue, independently of how fast the host runs.
      let quiet = 0;
      for (let turn = 0; turn < 40; turn++) {
        const before = counters.activity;
        scene.router.flush();
        mock.timers.tick(1);
        await setImmediate();
        await application.whenCommitted();
        assert.deepEqual(errors, []);
        quiet = before === counters.activity && !scene.router.outbox.length ? quiet + 1 : 0;
        if (quiet >= 5) return;
      }
      throw Error("Host work did not settle in 40 turns");
    },
    focused,
    async advanceClock(target, observe) {
      assert.ok(target >= Date.now(), "Journey deadline already passed");
      while (Date.now() < target) {
        await turn(Math.min(journeyTickMs, target - Date.now()));
        observe?.();
      }
    },
    async observeTurn() {
      await turn(0);
    },
    async checkJourneyEnd() {
      assert.equal(replies.pending, 0, "Replies pending at the fixed journey deadline");
      assert.equal(
        scene.router.outbox.length,
        0,
        "Native observations pending at the journey deadline",
      );
      await application.whenCommitted();
    },
    key(name) {
      const key = name === "Select" ? "OK" : name.toLowerCase();
      for (const press of [true, false]) {
        if (useRouter) {
          scene.router.press(key, press);
          scene.router.flush();
        } else dispatch(key, press);
      }
    },
    checkFocus(expected) {
      assert.equal(application.input.focusedID, expected, "Acknowledged application focus");
      assert.equal(scene.router.physical?.fields.id, expected, "Observed host focus");
    },
    async close() {
      await application?.dispose();
      assert.equal(scene.nodes.size, 1, "Host scene leaked nodes");
      assert.equal(scene.listenerCount, 0, "Host scene leaked listeners");
    },
  };
}

async function replay(
  output,
  name,
  workload,
  nativeCosts,
  engine,
  extended,
  journeys,
  delayMs,
  payloadResolution,
) {
  const url = pathToFileURL(output).href;
  const jsCalls = await startJsCalls(url);
  const counters = createCounters(
    journeys ? journeyTolerances : extended ? engineTolerances : standaloneTolerances,
  );
  const replies = journeys ? createReplyGate(delayMs) : undefined;
  const payloadMeter = payloadResolution && createPayloadMeter();
  if (replies) {
    let preparing = false;
    const recordCommit = counters.recordCommit;
    const discardPreparation = () => {
      if (preparing) counters.add("preparationsDiscarded");
      preparing = false;
    };
    Object.assign(counters, {
      reactCommit: () => replies.commit(),
      recordCommit(...args) {
        recordCommit(...args);
        if (engine === "direct") replies.commit();
      },
      startPreparation() {
        discardPreparation();
        preparing = true;
        counters.add("preparationsStarted");
      },
      discardPreparation,
      applyPreparation() {
        preparing = false;
      },
    });
  }
  const step = (label, run) =>
    counters.step(label, async () => {
      if (payloadMeter) await payloadMeter.step(label, run);
      else await run();
      for (const [counter, count] of Object.entries(await jsCalls.take()))
        counters.add(counter, count);
    });
  const marks = [];
  const log = console.log;
  console.log = (message, ...other) => {
    if (typeof message === "string" && message.startsWith("RNR_T "))
      marks.push(message.split(" ")[1]);
    else if (!String(message).startsWith("RNR_TV_")) console.error(message, ...other);
  };
  globalThis.__RNR_HOST_COUNTERS__ = counters;
  const epoch = 1700000000000;
  mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: epoch });
  const now = mock.method(performance, "now", () => Date.now() - epoch);
  let port;
  let phases;
  try {
    await step("startup", async () => {
      const api = await import(url);
      port = host(
        api,
        counters,
        name !== "native-stack" && name !== "router-stack",
        nativeCosts,
        replies,
        payloadMeter,
        payloadResolution,
      );
      port.mount();
      if (journeys) {
        phases = referenceJourneyPhases(workload, api.journeyDataDelays.details, delayMs);
        await port.observeTurn();
        await port.advanceClock(epoch + phases[0].endMs - journeyTickMs);
      } else await port.settle();
      port.checkFocus(workload.start);
      assert.ok(marks.includes("render-start"), "Missing startup trace phase render-start");
      if (engine === "planned")
        assert.ok(marks.includes("commit-layout-solved"), "Missing planned layout marker");
    });
    if (journeys) {
      let expected = workload.start;
      let requestedAt;
      const observeFocus = () => {
        if (requestedAt === undefined || !port.focused(expected)) return;
        counters.add("focusWaitMs", Date.now() - requestedAt);
        requestedAt = undefined;
      };
      for (const phase of phases.slice(1)) {
        await step(phase.label, async () => {
          for (const { key, atMs, expect } of phase.keys) {
            await port.advanceClock(epoch + atMs, observeFocus);
            port.checkFocus(expected);
            expected = expect;
            requestedAt = Date.now();
            port.key(key);
            await port.observeTurn();
            observeFocus();
          }
          const last = phase === phases.at(-1);
          // A tick at the boundary runs in the following phase. Include the
          // final tick so anything still due has a measured place to finish.
          const end = phase.endMs - (last ? 0 : journeyTickMs);
          await port.advanceClock(epoch + end, observeFocus);
          if (last) {
            port.checkFocus(expected);
            await port.checkJourneyEnd();
          }
        });
      }
      return {
        phaseEndsMs: Object.fromEntries(phases.map(({ label, endMs }) => [label, endMs])),
        steps: counters.steps,
        ...(payloadMeter && { payloadBytes: payloadMeter.steps }),
      };
    }
    for (const { label, key, expect, advance = 0 } of workload.steps) {
      const run = async () => {
        port.key(key);
        await port.settle();
        // Replay simulated data waves at their pinned times, yielding after each
        // clock tick. The counts never depend on real elapsed time.
        for (let elapsed = 0; elapsed < advance; elapsed += 10) {
          mock.timers.tick(10);
          await port.settle();
        }
        port.checkFocus(expect);
      };
      if (label) await step(label, run);
      else {
        await run();
        await jsCalls.take();
      }
    }
    return counters.steps;
  } finally {
    try {
      replies?.close();
      await port?.close();
    } finally {
      jsCalls.close();
      now.mock.restore();
      mock.timers.reset();
      console.log = log;
      delete globalThis.__RNR_HOST_COUNTERS__;
    }
  }
}

export async function recordStandalone({
  runtime = root,
  workload: filter,
  engine = "planned",
  extended = engine === "direct",
  journeys = false,
  replyDelayMs,
  payloadResolution,
} = {}) {
  extended ||= journeys;
  assert.ok(!payloadResolution || journeys, "Payload measurement requires a reference journey");
  const selected = journeys
    ? referenceJourneys(root, { includeRowCross: !!payloadResolution })
    : workloads;
  assert.ok(!filter || Object.hasOwn(selected, filter), `Unknown workload ${filter}`);
  const directory = mkdtempSync(join(root, ".local", "perf-counters-"));
  const report = journeys
    ? {
        schema: journeySchema,
        engine,
        replyDelayMs: replyDelayMs ?? "next-commit",
        phaseEndsMs: {},
        workloads: {},
      }
    : extended
      ? { schema: engineSchema, engine, workloads: {} }
      : { schema: standaloneSchema, workloads: {} };
  if (payloadResolution) report.payloadBytes = { uiResolution: payloadResolution, workloads: {} };
  try {
    const nativeCosts = nativeRasterCosts(runtime);
    for (const [name, workload] of Object.entries(selected)) {
      if (filter && filter !== name) continue;
      try {
        const output = await bundle(
          runtime,
          directory,
          name,
          workload,
          engine,
          extended,
          journeys,
          payloadResolution,
        );
        const result = await replay(
          output,
          name,
          workload,
          nativeCosts,
          engine,
          extended,
          journeys,
          replyDelayMs,
          payloadResolution,
        );
        if (journeys) {
          report.phaseEndsMs[name] = result.phaseEndsMs;
          report.workloads[name] = result.steps;
          if (report.payloadBytes) report.payloadBytes.workloads[name] = result.payloadBytes;
        } else report.workloads[name] = result;
      } catch (error) {
        throw Error(`Host counter workload ${name} failed`, { cause: error });
      }
    }
    verifyReport(report);
    return report;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
