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
import { createReplyGate, referenceJourneys } from "./reference-journeys.mjs";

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

async function bundle(runtime, directory, name, workload, engine, extended, journeys) {
  const [{ buildRokuReactModules }, { rokuPlugin }, { rokuBuildProfile }] = await Promise.all(
    ["build/frontend.mjs", "build/esbuild.mjs", "build/environment.mjs"].map((file) =>
      load(runtime, file),
    ),
  );
  const fixtureRoot = join(root, "examples", name);
  let application = workload.fixture && join(root, "examples", workload.fixture);
  let routerNavigation;
  if (!application) {
    const { routerAppSource, routerNavigationSource } = await load(runtime, "build/expoRoutes.mjs");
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
      "export function mount(context) {",
      "  return mountApplication(context, { errorScreen: false, webRuntime: 'host', createContent() {",
      `    return { element: createElement(require(${js(application)}).default) };`,
      "  }});",
      "}",
    ].join("\n"),
  );
  const installed = new Set();
  const direct = engine === "direct";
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
        rokuPlugin({ root: runtime, generatedDirectory: directory, routerNavigation }),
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

function host(api, counters, useRouter, nativeCosts, replies) {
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
  // Same synchronous metrics as the host proxy, with SDK-style retained font
  // readiness as in the single-Down replay. No machine fonts are consulted.
  const text = new api.FontResources(
    scene,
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
  text.preparedFieldFont = (style) => text.readyFont(style);
  text.readRetainedFontLineHeight = (ref) => text.retainedLineHeight(ref);
  const textRaster = counters.raster(
    new api.TextRasterCache({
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
    }),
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
        scene,
        text,
        textRaster,
        viewport: { width: 1920, height: 1080 },
        graphics: {
          effects: true,
          cornerMasks: ["top-left", "top-right", "bottom-left", "bottom-right"],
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
    async waitForFocus(expected, wait = 0) {
      const start = Date.now();
      await turn(0);
      while (Date.now() - start <= wait + 12_000) {
        if (Date.now() - start >= wait && focused(expected)) return Date.now() - start;
        await turn(5);
      }
      this.checkFocus(expected);
      throw Error("Host focus did not reach its observation barrier");
    },
    async finishJourneyStep() {
      let quiet = 0;
      for (let elapsed = 0; elapsed <= 12_000; elapsed += 5) {
        const before = counters.activity;
        await turn(5);
        quiet =
          before === counters.activity && !replies.pending && !scene.router.outbox.length
            ? quiet + 1
            : 0;
        if (quiet === 5) return;
      }
      throw Error("Late-reply host work did not settle");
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

async function replay(output, name, workload, nativeCosts, engine, extended, journeys, delayMs) {
  const url = pathToFileURL(output).href;
  const jsCalls = await startJsCalls(url);
  const counters = createCounters(
    journeys ? journeyTolerances : extended ? engineTolerances : standaloneTolerances,
  );
  const replies = journeys ? createReplyGate(delayMs) : undefined;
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
      await run();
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
  try {
    await step("startup", async () => {
      const api = await import(url);
      port = host(
        api,
        counters,
        name !== "native-stack" && name !== "router-stack",
        nativeCosts,
        replies,
      );
      port.mount();
      if (journeys) {
        await port.waitForFocus(workload.start);
        await port.finishJourneyStep();
      } else await port.settle();
      port.checkFocus(workload.start);
      assert.ok(marks.includes("render-start"), "Missing startup trace phase render-start");
      if (engine === "planned")
        assert.ok(marks.includes("commit-layout-solved"), "Missing planned layout marker");
    });
    if (journeys) {
      await step("pick-profile", async () => {
        for (const { key, expect } of workload.setup) {
          port.key(key);
          await port.waitForFocus(expect, key === "Select" ? 500 : 0);
          await port.finishJourneyStep();
        }
      });
      for (const { label, key, expect, wait } of workload.steps) {
        await step(label, async () => {
          if (key) port.key(key);
          const elapsed = await port.waitForFocus(expect, wait);
          if (key) counters.add("focusWaitMs", elapsed);
          // Delimit Select at its focus acknowledgement. Later app waves are
          // charged to the journey's existing wait phase.
          if (key !== "Select") await port.finishJourneyStep();
        });
      }
      return counters.steps;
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
} = {}) {
  extended ||= journeys;
  const selected = journeys ? referenceJourneys(root) : workloads;
  assert.ok(!filter || Object.hasOwn(selected, filter), `Unknown workload ${filter}`);
  const directory = mkdtempSync(join(root, ".local", "perf-counters-"));
  const report = journeys
    ? { schema: journeySchema, engine, replyDelayMs: replyDelayMs ?? "next-commit", workloads: {} }
    : extended
      ? { schema: engineSchema, engine, workloads: {} }
      : { schema: standaloneSchema, workloads: {} };
  try {
    const nativeCosts = nativeRasterCosts(runtime);
    for (const [name, workload] of Object.entries(selected)) {
      if (filter && filter !== name) continue;
      try {
        const output = await bundle(runtime, directory, name, workload, engine, extended, journeys);
        report.workloads[name] = await replay(
          output,
          name,
          workload,
          nativeCosts,
          engine,
          extended,
          journeys,
          replyDelayMs,
        );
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
