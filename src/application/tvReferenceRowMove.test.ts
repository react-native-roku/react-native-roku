import { createElement as h } from "react";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

// The replay counts Direct layout and commit work, regardless of the default
// renderer selected for other tests in the same Vitest invocation.
vi.mock("../react-native/nativeRootEngine", () => vi.importActual("../direct/index"));

// Counts every component function React calls. Both entry points that make
// elements (createElement and the automatic JSX runtime) pass their component
// types through one wrapper, so the renderer's own components (Pressable, View,
// FlatList) are counted next to the application's.
const renders = vi.hoisted(() => ({ counts: new Map<string, number>() }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  const { countable } = await import("./renderCounter.fixture");
  return {
    ...actual,
    createElement: (type: unknown, ...rest: unknown[]) =>
      (actual.createElement as (...args: unknown[]) => unknown)(
        countable(type, renders.counts, actual),
        ...rest,
      ),
  };
});
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react/jsx-dev-runtime")>();
  const { countable } = await import("./renderCounter.fixture");
  const react = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    jsxDEV: (type: unknown, ...rest: unknown[]) =>
      (actual.jsxDEV as (...args: unknown[]) => unknown)(
        countable(type, renders.counts, react),
        ...rest,
      ),
  };
});
vi.mock("react/jsx-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react/jsx-runtime")>();
  const { countable } = await import("./renderCounter.fixture");
  const react = await vi.importActual<typeof import("react")>("react");
  const wrap =
    (make: (...args: unknown[]) => unknown) =>
    (type: unknown, ...rest: unknown[]) =>
      make(countable(type, renders.counts, react), ...rest);
  return {
    ...actual,
    jsx: wrap(actual.jsx as (...args: unknown[]) => unknown),
    jsxs: wrap(actual.jsxs as (...args: unknown[]) => unknown),
  };
});

import appConfig from "../../examples/tv-reference/roku.config.json";
import Entry from "../../examples/tv-reference/src/Entry";
import { DirectLayout } from "../direct/layout";
import { DirectScene } from "../direct/scene";
import { TextRasterCache } from "../graphics/TextRasterCache";
import { FontResources } from "../layout/FontResources";
import { measurePackagedFace, type PackagedFontFace } from "../layout/packagedFontMetrics";
import * as focusTable from "../react-native/root/focusTable";
import { routeOf } from "../scene/focusRouterEvent";
import { resolveUiResolution } from "../scene/uiResolution";
import { RokuKeySession } from "../services/RokuKeySession";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { mountApplication } from "./mountApplication";

const require = createRequire(import.meta.url);
const { packagedFontMetrics } = require("../../build/packagedFontMetrics.mjs") as {
  packagedFontMetrics(paths: Record<string, string>): Record<string, PackagedFontFace>;
};
const { assets, ...fonts } = appConfig.fonts;
const faces = packagedFontMetrics(
  Object.fromEntries(Object.entries(assets).map(([name, file]) => [name, require.resolve(file)])),
);
const viewport = { width: 1920, height: 1080 };
const computeTable = focusTable.focusTableAround;

/** What one remote key cost, counted on the host. */
interface KeyCost {
  /** Calls React made to each component, by name. */
  readonly renders: Readonly<Record<string, number>>;
  readonly componentRenders: number;
  /** Native batches the key's commits issued. */
  readonly commits: number;
  /** Nodes the Direct commit examined when it chose field writes. */
  readonly sceneVisits: number;
  readonly fieldWrites: number;
  readonly nodeCreates: number;
  readonly yogaCalculations: number;
  /** Nodes the layout readback visited after a calculation. */
  readonly layoutVisits: number;
  readonly textMeasures: number;
  /** Focus tables computed for the router, each from the focused node outward. */
  readonly focusTables: number;
}

/** Launches TV Reference, picks the first profile, waits for every Home row,
 * then sends each key and settles before the next one. */
async function replay(keys: readonly string[]) {
  vi.useFakeTimers();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const stats = {
    commits: 0,
    sceneVisits: 0,
    layoutVisits: 0,
    calculations: 0,
    measures: 0,
    tables: 0,
  };
  const flush = DirectScene.prototype.flush;
  const flushSpy = vi.spyOn(DirectScene.prototype, "flush").mockImplementation(function (
    this: DirectScene,
    ...args: Parameters<DirectScene["flush"]>
  ) {
    const port = this.port as unknown as { hostCommits: number };
    const before = port.hostCommits;
    const measures = this.layout.measures;
    flush.apply(this, args);
    stats.commits += port.hostCommits - before;
    stats.sceneVisits += this.visits;
    stats.measures += this.layout.measures - measures;
  });
  const calculate = DirectLayout.prototype.calculate;
  const calculateSpy = vi.spyOn(DirectLayout.prototype, "calculate").mockImplementation(function (
    this: DirectLayout,
  ) {
    const before = this.calculations;
    const result = calculate.call(this);
    stats.calculations += this.calculations - before;
    if (this.calculations !== before) stats.layoutVisits += this.visits;
    return result;
  });
  const tableSpy = vi
    .spyOn(focusTable, "focusTableAround")
    .mockImplementation((...args: Parameters<typeof computeTable>) => {
      stats.tables++;
      return computeTable(...args);
    });
  const sessionKeys = new RokuKeySession();
  const scene = new RoutedSceneGraph(
    (event) =>
      sessionKeys.handle(String(event.key), event.press === true, app.remote, routeOf(event)),
    { cacheNativeNodes: true },
  );
  const text = new FontResources(
    scene,
    {
      async ready() {},
      metrics(ref) {
        const { uri, size } = scene.nodes.get(ref.id)!.fields;
        const face = faces[String(uri).slice(5)];
        if (!face) throw Error(`Missing test font: ${uri}`);
        return measurePackagedFace(face, Number(size));
      },
    },
    {
      ...fonts,
      assets: Object.fromEntries(Object.keys(assets).map((name) => [name, `pkg:/${name}`])),
    },
  );
  const app = mountApplication(
    {
      scene,
      viewport,
      uiResolution: resolveUiResolution(viewport, viewport)!.resolution,
      text,
      packagedFontMetrics: faces,
      textRaster: new TextRasterCache({
        async draw(_specs, name) {
          // The device draws on another thread and replies a little later.
          await new Promise((resolve) => setTimeout(resolve, 20));
          return `tmp:/${name}.png`;
        },
        async mask() {
          throw Error("Expected a native draw");
        },
        async write() {
          throw Error("Expected a native draw");
        },
        async delete() {},
        dispose() {},
      }),
    },
    {
      webRuntime: "host",
      errorScreen: false,
      createContent: () => ({ element: h(Entry) }),
    },
  );
  // Native observations reach JavaScript between timer turns, as on a TV.
  const advance = async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 5) {
      scene.router.flush();
      await vi.advanceTimersByTimeAsync(Math.min(5, ms - elapsed));
      await app.whenCommitted();
    }
    await vi.advanceTimersByTimeAsync(0);
    scene.router.flush();
  };
  const costs: KeyCost[] = [];
  try {
    await advance(30);
    expect(app.inputSnapshot().focusedID).toBe("profile:0");
    for (const key of ["OK"]) {
      scene.router.press(key);
      scene.router.press(key, false);
    }
    await advance(4_000);
    expect(app.inputSnapshot().focusedID).toBe("card:0:0");
    for (const key of keys) {
      renders.counts.clear();
      Object.assign(stats, {
        commits: 0,
        sceneVisits: 0,
        layoutVisits: 0,
        calculations: 0,
        measures: 0,
        tables: 0,
      });
      const operations = scene.operations.length;
      // The press and the release each reach JavaScript on their own.
      scene.router.press(key);
      scene.router.flush();
      scene.router.press(key, false);
      scene.router.flush();
      await advance(1_050);
      const written = scene.operations.slice(operations);
      costs.push({
        renders: Object.fromEntries([...renders.counts].sort()),
        componentRenders: [...renders.counts.values()].reduce((a, b) => a + b, 0),
        commits: stats.commits,
        sceneVisits: stats.sceneVisits,
        fieldWrites: written.filter(({ operation }) => operation === "set").length,
        nodeCreates: written.filter(({ operation }) => operation === "create").length,
        yogaCalculations: stats.calculations,
        layoutVisits: stats.layoutVisits,
        textMeasures: stats.measures,
        focusTables: stats.tables,
      });
    }
    return { costs, focused: app.inputSnapshot().focusedID };
  } finally {
    await app.dispose();
    flushSpy.mockRestore();
    calculateSpy.mockRestore();
    tableSpy.mockRestore();
    log.mockRestore();
    vi.useRealTimers();
  }
}

// The replay verifies focus in either configuration. The render and layout
// ceilings are for the production Direct configuration.
const directCounters = process.env.RNR_TEST_ENGINE === "direct";

it("moves along a Home row by rendering only what focus changed and laying nothing out", async () => {
  const { costs, focused } = await replay(["right", "right", "right", "left"]);
  expect(focused).toBe("card:0:2");
  if (!directCounters) return;
  if (process.env.RNR_ROW_COST_REPORT)
    writeFileSync(process.env.RNR_ROW_COST_REPORT, JSON.stringify(costs, null, 1));
  for (const [index, cost] of costs.entries()) {
    const key = `key ${index + 1} ${JSON.stringify(cost.renders)}`;
    // The two cards whose focus changed render, along with the screen that
    // owns the hero and the hero itself. Memoized rows, cards and the rail do not.
    expect(cost.renders.RokuPressable, key).toBe(2);
    expect(cost.renders.Home, key).toBe(1);
    expect(cost.renders.Hero, key).toBe(1);
    for (const skipped of ["Card", "Row", "NavRail", "NavItem", "ProfilePicker", "Detail"])
      expect(cost.renders[skipped] ?? 0, `${skipped} ${key}`).toBe(0);
    expect(cost.componentRenders, key).toBeLessThanOrEqual(36);
    // One commit, writing the hero, the two cards and the replaced artwork.
    expect(cost.commits, key).toBe(1);
    expect(cost.sceneVisits, key).toBeLessThanOrEqual(11);
    expect(cost.nodeCreates, key).toBeLessThanOrEqual(1);
    expect(cost.fieldWrites, key).toBeLessThanOrEqual(43);
    expect(cost.focusTables, key).toBeLessThanOrEqual(1);
    // Focus paint, new hero text of the same size and a swapped image change
    // no box, so Yoga has nothing to solve and nothing is read back.
    expect(cost.yogaCalculations, key).toBe(0);
    expect(cost.layoutVisits, key).toBe(0);
    expect(cost.textMeasures, key).toBe(0);
  }
});

it("solves only the hero title's own box when a long title wraps onto a second line", async () => {
  const { costs, focused } = await replay(["right", "right", "right", "right", "right", "left"]);
  expect(focused).toBe("card:0:4");
  if (!directCounters) return;
  // Card 4 has the long title that wraps. Moving onto or off it resizes the
  // hero title inside its fixed box, and nothing else.
  for (const [index, cost] of costs.entries()) {
    const key = `key ${index + 1} ${JSON.stringify(cost.renders)}`;
    expect(cost.commits, key).toBe(1);
    expect(cost.yogaCalculations, key).toBeLessThanOrEqual(index >= 3 ? 1 : 0);
    expect(cost.layoutVisits, key).toBeLessThanOrEqual(15);
    expect(cost.textMeasures, key).toBeLessThanOrEqual(1);
  }
  expect(costs.map(({ yogaCalculations }) => yogaCalculations)).toEqual([0, 0, 0, 1, 1, 1]);
});
