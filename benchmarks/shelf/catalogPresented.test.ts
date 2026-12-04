import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h, type ComponentType } from "react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { ParagraphLayoutCache } from "../../src/layout/paragraphCache";
import { flexLayoutStatistics } from "../../src/layout/flexLayout";
import type { SdkSceneGraph } from "../../src/scene/SdkSceneGraph";
import { SdkTextMetrics } from "../../src/scene/SdkTextMetrics";
import { RecordingSceneGraph, type RecordedSceneNode } from "../../src/testing/RecordingSceneGraph";
import { createNativeRoot } from "../../src/react-native/createNativeRoot";
import { NativeInput } from "../../src/react-native/NativeInput";
import { catalogTitle, viewport } from "./shared/shelf";

// Roku measures text through this module. Count the reads, which are native
// calls on a device, and give each font a line height of 1.3 times its size.
const roku = vi.hoisted(() => ({
  widthReads: 0,
  heightProbes: 0,
  size: (font: unknown) => Number((font as { fields: { size: number } }).fields.size),
}));
vi.mock("@roku-sdk/runtime/font", () => ({
  getFontMeasure: () => ({
    getOneLineHeight: (font: unknown) => (roku.heightProbes++, roku.size(font) * 1.3),
    getOneLineWidth: (font: unknown, text: string) => (
      roku.widthReads++,
      text.length * roku.size(font) * 0.52
    ),
  }),
}));

// Same setup as catalogIdeal.test.ts: the consumer copies shared/shelf.ts next
// to the screens as ./shelf, so do the same in a scratch folder inside the
// package and let react and react-native resolve as they do for other tests.
const here = fileURLToPath(new URL(".", import.meta.url));
const scratchParent = join(here, "../../.local");
let scratch = "";
type Screen = { default: ComponentType };
let catalog: Screen, presented: Screen;

beforeAll(async () => {
  mkdirSync(scratchParent, { recursive: true });
  scratch = mkdtempSync(join(scratchParent, "catalog-presented-test-"));
  copyFileSync(join(here, "shared/shelf.ts"), join(scratch, "shelf.ts"));
  for (const file of ["CatalogScreen.tsx", "CatalogPresentedScreen.tsx"])
    copyFileSync(join(here, "react/src", file), join(scratch, file));
  catalog = await import(/* @vite-ignore */ join(scratch, "CatalogScreen.tsx"));
  presented = await import(/* @vite-ignore */ join(scratch, "CatalogPresentedScreen.tsx"));
});
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function snapshot(node: RecordedSceneNode): unknown {
  // A field can refer to another node (a font); compare it by kind.
  const fields = Object.fromEntries(
    Object.entries(node.fields).map(([name, value]) => [
      name,
      value && typeof value === "object" && "children" in value
        ? `node:${(value as RecordedSceneNode).type}`
        : value,
    ]),
  );
  return { type: node.type, fields, children: node.children.map(snapshot) };
}

// Generated ids come from a counter shared by every root. Number them by first
// appearance within a journey instead.
function numbered(generated: Map<string, string>, value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, entry) =>
      typeof entry === "string" && entry.startsWith("_roku-")
        ? (generated.get(entry) ?? generated.set(entry, "generated-" + generated.size).get(entry))
        : entry,
    ),
  );
}

/** Work counted over one phase of a move. */
const counters = {
  yogaSolves: () => flexLayoutStatistics.solves,
  yogaMeasures: () => flexLayoutStatistics.measures,
  yogaStyleWrites: () => flexLayoutStatistics.styleWrites,
  // Reads of text width and font height from Roku, which are native calls.
  widthReads: () => roku.widthReads,
  heightProbes: () => roku.heightProbes,
  // Text layouts that missed the paragraph cache and were computed.
  textLayouts: () => layoutsComputed.count,
};
const layoutsComputed = { count: 0 };
type Counts = Record<keyof typeof counters | "fieldWrites" | "nativeBatches", number>;
type Step = {
  name: string;
  tree: unknown;
  early: boolean;
  /** Counts for the key press and for React's commit after the observation. */
  key: Counts;
  catchUp: Counts;
  /** Counts for the idle time after that commit, when `idle` was asked for. */
  idle: Counts | undefined;
};

// One journey on one screen. Directional keys move focus the way the device
// does: the renderer sends a native focus request, and the device later reports
// which card has focus. Moves cover short and long titles and a scroll.
async function journey(Screen: ComponentType, idle = false) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  // The device's text engine, with its width cache and paragraph cache.
  const text = new SdkTextMetrics(
    Object.assign(scene, { native: (ref: unknown) => ({ r: ref }) }) as unknown as SdkSceneGraph,
    { assets: { Inter: "pkg:/fonts/font.ttf" }, defaultFamily: "Inter" },
  );
  await text.prepare({ fontSize: 30 });
  await text.prepare({ fontSize: 20 });
  const root = createNativeRoot(scene, {
    viewport,
    packagedFontMetrics: {
      Inter: {
        units: 100,
        ascent: 100,
        descent: -30,
        gap: 0,
        missing: 52,
        ascii: String.fromCharCode(52).repeat(128),
        ranges: [],
      },
    },
    input,
    text,
    onError(error) {
      throw error;
    },
  });
  const steps: Step[] = [];
  const generated = new Map<string, string>();
  const idOf = (node: RecordedSceneNode) => String(node.fields.id);
  const selection = () => [...scene.nodes.values()].find((node) => node.fields.id === "selection")!;
  const snapshotCounts = () =>
    ({
      ...Object.fromEntries(Object.entries(counters).map(([name, read]) => [name, read()])),
      fieldWrites: scene.operations.filter(({ operation }) => operation === "set").length,
      nativeBatches: scene.hostCommits,
    }) as Counts;
  const since = (before: Counts) => {
    const now = snapshotCounts();
    return Object.fromEntries(
      Object.entries(now).map(([name, value]) => [name, value - before[name as keyof Counts]]),
    ) as Counts;
  };
  async function move(key: "up" | "down" | "left" | "right") {
    const mark = scene.operations.length;
    const start = snapshotCounts();
    expect(input.dispatch({ key, phase: "down" })).toBe(true);
    input.dispatch({ key, phase: "up" });
    const requests = scene.operations.slice(mark);
    // The title's text was written before any React commit followed the key.
    const early = requests.some(({ node, field }) => node === selection().id && field === "text");
    const target = requests.find(({ field, value }) => field === "gainFocus" && value === true);
    expect(target, key).toBeDefined();
    const keyCounts = since(start);
    const observed = snapshotCounts();
    input.observeFocus(idOf(scene.nodes.get(target!.node)!), true);
    await root.whenCommitted();
    const catchUp = since(observed);
    const quiet = snapshotCounts();
    if (idle) await vi.advanceTimersByTimeAsync(500);
    steps.push({
      key: keyCounts,
      catchUp,
      idle: idle ? since(quiet) : undefined,
      name: `${key} to ${idOf(scene.nodes.get(target!.node)!)}`,
      tree: numbered(generated, snapshot(scene.root)),
      early,
    });
  }

  root.render(h(Screen));
  await root.whenCommitted();
  input.observeFocus("shelf-0", true);
  await root.whenCommitted();
  if (idle) await vi.advanceTimersByTimeAsync(500);
  for (const key of [
    "right", // 1: long title after a short one
    "right", // 2
    "right", // 3: short title
    "left", // 2: long
    "down", // 10: scrolls to the second row
    "right", // 11
    "right", // 12: short
    "down", // 20: the third row
    "left", // 19
    "up", // 11
    "up", // 3
    "left", // 2
    "left", // 1
    "left", // 0: short
  ] as const)
    await move(key);
  expect(selection().fields.text).toContain(catalogTitle(0));
  root.unmount();
  input.dispose();
  return steps;
}

beforeAll(() => {
  const store = ParagraphLayoutCache.prototype.store;
  vi.spyOn(ParagraphLayoutCache.prototype, "store").mockImplementation(function (
    this: unknown,
    ...args
  ) {
    layoutsComputed.count++;
    return store.apply(this as ParagraphLayoutCache, args);
  });
});
afterAll(() => vi.restoreAllMocks());

it("draws the same native tree as the plain catalog after every move", async () => {
  const plain = await journey(catalog.default);
  const early = await journey(presented.default);
  expect(early.map(({ name }) => name)).toEqual(plain.map(({ name }) => name));
  for (const [index, expected] of plain.entries())
    expect(early[index].tree, expected.name).toEqual(expected.tree);
  // The plain screen never writes ahead of React. The presented one does on
  // every move, including short to long and long to short titles.
  expect(plain.filter(({ early }) => early)).toEqual([]);
  expect(early.every(({ early }) => early)).toBe(true);
  // The moves reached long and short titles and the scroll.
  const text = JSON.stringify(plain.map(({ tree }) => tree));
  expect(text).toContain("translation");
  expect(text).toContain("A feature-length selection");
});

const sum = (counts: Counts, names: Array<keyof Counts>) =>
  names.reduce((total, name) => total + counts[name], 0);

it("makes React's commit after a presentation no more work than without one", async () => {
  const plain = await journey(catalog.default);
  const early = await journey(presented.default);
  for (const [index, expected] of plain.entries()) {
    const { name } = expected;
    const catchUp = early[index].catchUp;
    // Layout: one calculation, no more node styles written than without.
    expect(catchUp.yogaSolves, name).toBeLessThanOrEqual(expected.catchUp.yogaSolves);
    expect(catchUp.yogaMeasures, name).toBeLessThanOrEqual(expected.catchUp.yogaMeasures);
    expect(catchUp.yogaStyleWrites, name).toBeLessThanOrEqual(expected.catchUp.yogaStyleWrites);
    // The title was laid out at key time and is not read or laid out again.
    expect(catchUp.widthReads, name).toBe(0);
    expect(catchUp.textLayouts, name).toBe(0);
    // The presentation already wrote the title and colours, so the catch-up
    // writes at most what a scroll needs.
    expect(catchUp.fieldWrites, name).toBeLessThanOrEqual(expected.catchUp.fieldWrites);
    expect(catchUp.nativeBatches, name).toBeLessThanOrEqual(expected.catchUp.nativeBatches);
    // Every native read of a move happens once, at key time or in the commit.
    const reads: Array<keyof Counts> = ["widthReads", "textLayouts"];
    expect(sum(early[index].key, reads) + sum(catchUp, reads), name).toBeLessThanOrEqual(
      sum(expected.key, reads) + sum(expected.catchUp, reads),
    );
    // Key time adds one font probe for its layout and no layout solve.
    expect(early[index].key.yogaSolves, name).toBe(0);
    expect(early[index].key.heightProbes, name).toBeLessThanOrEqual(1);
  }
  // Horizontal moves needed no native update at all after the observation.
  const horizontal = early.filter(({ name }) => /^(left|right)/.test(name));
  expect(horizontal.every(({ catchUp }) => catchUp.fieldWrites === 0)).toBe(true);
  // Not even an empty native batch: a full tree commit opens one every time,
  // so this also shows the commit took the stable path.
  expect(horizontal.every(({ catchUp }) => catchUp.nativeBatches === 0)).toBe(true);
});

it("lays a title out once at key time, including a title that is new and short", async () => {
  const early = await journey(presented.default);
  // Every move laid out its title at most once in total. A short title shown
  // for the first time is kept for the commit instead of being laid out twice.
  for (const { name, key, catchUp } of early)
    expect(key.textLayouts + catchUp.textLayouts, name).toBeLessThanOrEqual(1);
  // A title shown again costs no layout and no native read at key time.
  const revisit = early.filter(({ name }) => ["left to shelf-2", "left to shelf-1"].includes(name));
  expect(revisit.length).toBe(3);
  for (const { name, key } of revisit) {
    expect(key.textLayouts, name).toBe(0);
    expect(key.widthReads, name).toBe(0);
  }
});

it("does no label work at key time for a screen that does not opt in", async () => {
  // The plain catalog is presented automatically (its cards differ only in
  // background color) but names no title, so a key press must not lay out,
  // read or probe any text.
  const plain = await journey(catalog.default);
  for (const { name, key } of plain) {
    expect(key.textLayouts, name).toBe(0);
    expect(key.widthReads, name).toBe(0);
    expect(key.heightProbes, name).toBe(0);
    expect(key.yogaSolves, name).toBe(0);
  }
});

it("lays the neighbours' titles out in idle time so no key lays one out", async () => {
  vi.useFakeTimers();
  try {
    const unprefetched = await journey(presented.default);
    const prefetched = await journey(presented.default, true);
    for (const [index, expected] of unprefetched.entries()) {
      const { name } = expected;
      const { key, catchUp, idle } = prefetched[index];
      // The same native tree after every move, with or without idle work.
      expect(prefetched[index].tree, name).toEqual(expected.tree);
      // Every move in the journey goes to a neighbour, so no key and no commit
      // lays out or reads any text from Roku. Without prefetching only revisits
      // are free.
      expect(key.textLayouts, name).toBe(0);
      expect(key.widthReads, name).toBe(0);
      expect(catchUp.textLayouts, name).toBe(0);
      expect(catchUp.widthReads, name).toBe(0);
      // Idle time lays out at most the four neighbours' titles, and reads
      // and writes nothing else natively.
      expect(idle!.textLayouts, name).toBeLessThanOrEqual(4);
      expect(idle!.fieldWrites, name).toBe(0);
      expect(idle!.nativeBatches, name).toBe(0);
      expect(idle!.yogaSolves, name).toBe(0);
      // The work moved, it did not grow: a move costs no more layouts and
      // native reads in total than before.
      expect(idle!.textLayouts, name).toBeLessThanOrEqual(
        unprefetched[index].key.textLayouts + unprefetched[index].catchUp.textLayouts + 4,
      );
    }
    // Prefetching laid the long titles out in idle time.
    expect(prefetched.reduce((total, { idle }) => total + idle!.textLayouts, 0)).toBeGreaterThan(0);
    const idleReads = prefetched.reduce((total, { idle }) => total + idle!.widthReads, 0);
    if (process.env.RNR_TEST_ENGINE === "direct") expect(idleReads).toBe(0);
    else expect(idleReads).toBeGreaterThan(0);
    // Without idle time, a first visit to a long title laid it out at key time.
    expect(unprefetched.some(({ key }) => key.textLayouts > 0)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
