import { expect, it } from "vitest";
import Yoga, {
  initialYogaArenaBytes,
  type YogaConfig,
  type YogaMeasure,
  type YogaNode,
} from "./yoga";
import loadInlined from "./yogaAssembly.inlined.mjs";
import loadOriginal from "./yogaAssembly.mjs";

// The inlined Yoga (scripts/derive-yoga.mjs) must lay out every tree exactly as
// the vendored build does. Random trees use every style the layout code sets,
// percentages, auto margins, absolute children, wrapping, gaps, display none
// and measured leaves, at definite and undefined available sizes.
type Lib = {
  HEAP32: Int32Array;
  rnrDefaultEdges?: Uint8Array;
  Config: { create(): { setPointScaleFactor(n: number): void } };
  Node: { createWithConfig(config: unknown): Record<string, (...args: never[]) => unknown> };
  MeasureCallback: { implement(methods: { measure: unknown }): unknown };
};
type ArenaLib = {
  HEAPU8: Uint8Array;
  _malloc(bytes: number): number;
  _free(address: number): void;
  Config: { create(): YogaConfig; destroy(config: YogaConfig): void };
  Node: { createWithConfig(config: YogaConfig): YogaNode; destroy(node: YogaNode): void };
  MeasureCallback: { implement(methods: { measure: YogaMeasure }): unknown };
};
const load = () =>
  [loadOriginal(), loadInlined({ INITIAL_MEMORY: initialYogaArenaBytes })] as unknown as [Lib, Lib];

function random(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

type Op = readonly [method: string, ...args: number[]];
type Plan = { readonly ops: Op[]; readonly measure?: number; readonly children: Plan[] };
function plan(next: () => number, depth: number): Plan {
  const pick = <T>(values: readonly T[]) => values[Math.floor(next() * values.length)]!;
  const length = () => pick([0, 1, 7.5, 13.25, 40, 96.4, 120, 333.33]);
  const percent = () => pick([0, 10, 25, 33.3, 50, 100]);
  const edge = () => pick([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const ops: Op[] = [];
  const maybe = (chance: number, op: () => Op) => {
    if (next() < chance) ops.push(op());
  };
  maybe(0.5, () => ["setFlexDirection", pick([0, 1, 2, 3])]);
  maybe(0.3, () => ["setFlexWrap", pick([0, 1, 2])]);
  maybe(0.4, () => ["setJustifyContent", pick([0, 1, 2, 3, 4, 5])]);
  maybe(0.4, () => ["setAlignItems", pick([0, 1, 2, 3, 4])]);
  maybe(0.2, () => ["setAlignSelf", pick([0, 1, 2, 3, 4])]);
  maybe(0.2, () => ["setAlignContent", pick([0, 1, 2, 3, 4, 6, 7])]);
  maybe(0.15, () => ["setPositionType", 2]);
  maybe(0.25, () => ["setPosition", edge(), length()]);
  maybe(0.1, () => ["setPositionPercent", edge(), percent()]);
  maybe(0.35, () => ["setMargin", edge(), pick([-8, 0, 4, 12.5, 24])]);
  maybe(0.1, () => ["setMarginPercent", edge(), percent()]);
  maybe(0.08, () => ["setMarginAuto", edge()]);
  maybe(0.35, () => ["setPadding", edge(), pick([0, 3, 8.25, 16])]);
  maybe(0.08, () => ["setPaddingPercent", edge(), percent()]);
  maybe(0.2, () => ["setBorder", edge(), pick([0, 1, 2.5])]);
  maybe(0.3, () => ["setWidth", length()]);
  maybe(0.15, () => ["setWidthPercent", percent()]);
  maybe(0.3, () => ["setHeight", length()]);
  maybe(0.15, () => ["setHeightPercent", percent()]);
  maybe(0.1, () => ["setMinWidth", length()]);
  maybe(0.05, () => ["setMinWidthPercent", percent()]);
  maybe(0.1, () => ["setMaxWidth", length()]);
  maybe(0.05, () => ["setMaxHeightPercent", percent()]);
  maybe(0.1, () => ["setMinHeight", length()]);
  maybe(0.1, () => ["setMaxHeight", length()]);
  maybe(0.3, () => ["setFlexGrow", pick([0, 1, 2, 0.5])]);
  maybe(0.3, () => ["setFlexShrink", pick([0, 1, 3])]);
  maybe(0.15, () => ["setFlexBasis", length()]);
  maybe(0.05, () => ["setFlexBasisPercent", percent()]);
  maybe(0.1, () => ["setFlex", pick([1, 2, -1])]);
  maybe(0.25, () => ["setGap", pick([0, 1]), pick([0, 6, 10.5])]);
  maybe(0.05, () => ["setAspectRatio", pick([0.5, 1, 16 / 9])]);
  maybe(0.1, () => ["setOverflow", pick([0, 1, 2])]);
  maybe(0.04, () => ["setDisplay", 1]);
  const leaf = depth >= 4 || next() < 0.3;
  const children = leaf
    ? []
    : Array.from({ length: Math.floor(next() * 5) + 1 }, () => plan(next, depth + 1));
  return { ops, children, ...(leaf && next() < 0.7 ? { measure: Math.floor(next() * 1000) } : {}) };
}

function layout(
  lib: Lib,
  root: Plan,
  width: number,
  height: number,
  direction: number,
  hints: boolean,
) {
  const config = lib.Config.create();
  config.setPointScaleFactor(1);
  const results: number[] = [];
  const nodes: Record<string, (...args: never[]) => unknown>[] = [];
  const build = (item: Plan) => {
    const node = lib.Node.createWithConfig(config);
    nodes.push(node);
    for (const [method, ...args] of item.ops) (node[method] as (...a: number[]) => void)(...args);
    // Direct populates this table from authored styles. Exercise both the
    // shortcut and the ordinary path on the same seeded trees.
    if (hints && lib.rnrDefaultEdges) {
      const handle = (node as typeof node & { L: { N: number } }).L.N;
      let mask = 7;
      for (const [method] of item.ops) {
        if (method.startsWith("setMargin")) mask &= ~1;
        if (method.startsWith("setPadding")) mask &= ~2;
        if (method === "setBorder") mask &= ~4;
      }
      lib.rnrDefaultEdges[lib.HEAP32[handle >> 2]! >>> 5] = mask;
    }
    if (item.measure !== undefined) {
      const seed = item.measure;
      node.setMeasureFunc!(
        lib.MeasureCallback.implement({
          // Text-like: wraps to the available width when it is limited.
          measure: (w: number, wMode: number, h: number, hMode: number) => {
            const natural = 20 + (seed % 230) + 0.37;
            const lines = wMode === 0 || natural <= w ? 1 : Math.ceil(natural / Math.max(w, 1));
            const outWidth = wMode === 1 ? w : wMode === 2 ? Math.min(natural, w) : natural;
            const outHeight = hMode === 1 ? h : lines * (14 + (seed % 9)) + 0.5;
            return { width: outWidth, height: hMode === 2 ? Math.min(outHeight, h) : outHeight };
          },
        }) as never,
      );
    }
    item.children.forEach((child, index) =>
      (node.insertChild as (c: unknown, i: number) => void)(build(child), index),
    );
    return node;
  };
  const top = build(root);
  (top.calculateLayout as (w: number, h: number, d: number) => void)(width, height, direction);
  for (const node of nodes) {
    const box = (node.getComputedLayout as () => Record<string, number>)();
    results.push(box.left!, box.top!, box.width!, box.height!);
  }
  return results;
}

it.each([false, true])(
  "matches vendored Yoga with edge hints %s",
  (hints) => {
    const next = random(20261129);
    let libs = load(),
      nodes = 0,
      aborted = 0;
    const silent = console.warn;
    // Yoga prints its assertion before it aborts; both builds must abort alike.
    console.warn = () => {};
    try {
      for (let index = 0; index < 600; index++) {
        const root = plan(next, 0);
        const width = [1920, 640, 333.5, Number.NaN][index % 4]!;
        const height = [1080, Number.NaN, 200.25][index % 3]!;
        const direction = index % 5 === 0 ? 2 : 1;
        const [original, inlined] = libs.map((lib) => {
          try {
            return layout(lib, root, width, height, direction, hints);
          } catch (error) {
            return String(error);
          }
        });
        if (typeof original === "string") {
          // An aborted instance cannot be used again.
          expect(inlined).toBe(original);
          aborted++;
          libs = load();
          continue;
        }
        nodes += original!.length / 4;
        expect(Array.isArray(inlined) && inlined.length).toBe(original!.length);
        for (let at = 0; at < original!.length; at++)
          if (!Object.is((inlined as number[])[at], original![at]))
            throw Error(
              `tree ${index}: value ${at} is ${(inlined as number[])[at]}, not ${original![at]}`,
            );
      }
    } finally {
      console.warn = silent;
    }
    // Yoga 2 asserts on some percentages under an undefined size; about one tree
    // in eight here. The rest lay out, value for value.
    expect(nodes).toBeGreaterThan(4500);
    expect(aborted).toBeLessThan(120);
    // 1,200 layouts: about half a second alone, much longer on a loaded machine.
  },
  60_000,
);

it("reuses a fitting second region in the same allocator size bucket", () => {
  const lib = loadInlined({ INITIAL_MEMORY: initialYogaArenaBytes }) as unknown as ArenaLib;
  const fitting = lib._malloc(588);
  const firstGuard = lib._malloc(8);
  const smaller = lib._malloc(580);
  const secondGuard = lib._malloc(8);
  lib.HEAPU8[firstGuard + 7] = 11;
  lib.HEAPU8[secondGuard + 7] = 19;
  // Free the fitting block first so the smaller block is at the head of the bucket.
  lib._free(fitting);
  lib._free(smaller);
  const reused = lib._malloc(588);
  try {
    expect(reused).toBe(fitting);
    lib.HEAPU8.fill(42, reused, reused + 588);
    expect(lib.HEAPU8[firstGuard + 7]).toBe(11);
    expect(lib.HEAPU8[secondGuard + 7]).toBe(19);
  } finally {
    lib._free(reused);
    lib._free(secondGuard);
    lib._free(firstGuard);
  }
});

it("grows the arena during measurement without changing the live tree or layout", () => {
  const overflowBytes = 3 * 1024 * 1024;
  function measureThroughAllocation(lib: ArenaLib, shouldGrow: boolean) {
    const config = lib.Config.create();
    const root = lib.Node.createWithConfig(config);
    const leaf = lib.Node.createWithConfig(config);
    root.insertChild(leaf, 0);
    const originalHeap = lib.HEAPU8;
    const marker = lib._malloc(1);
    expect(marker).toBeGreaterThan(0);
    lib.HEAPU8[marker] = 42;
    let allocation = 0;
    let height = 17;
    leaf.setMeasureFunc(
      lib.MeasureCallback.implement({
        measure: () => {
          if (!allocation) {
            allocation = lib._malloc(overflowBytes);
            expect(allocation).toBeGreaterThan(0);
            lib.HEAPU8[allocation + overflowBytes - 1] = 123;
          }
          return { width: 57, height };
        },
      }),
    );
    try {
      root.calculateLayout(Number.NaN, Number.NaN, Yoga.DIRECTION_LTR);
      const first = leaf.getComputedLayout();
      expect(lib.HEAPU8 !== originalHeap).toBe(shouldGrow);
      expect(lib.HEAPU8[marker]).toBe(42);
      expect(lib.HEAPU8[allocation + overflowBytes - 1]).toBe(123);
      expect(first).toMatchObject({ width: 57, height: 17 });
      height = 29;
      leaf.markDirty();
      root.calculateLayout(Number.NaN, Number.NaN, Yoga.DIRECTION_LTR);
      const second = leaf.getComputedLayout();
      expect(second).toMatchObject({ width: 57, height: 29 });
      return [first, second, root.getComputedLayout()];
    } finally {
      lib._free(allocation);
      lib._free(marker);
      root.removeChild(leaf);
      lib.Node.destroy(leaf);
      lib.Node.destroy(root);
      lib.Config.destroy(config);
    }
  }

  const [original, smaller] = load() as unknown as [ArenaLib, ArenaLib];
  expect(smaller.HEAPU8.byteLength).toBe(initialYogaArenaBytes);
  expect(measureThroughAllocation(smaller, true)).toEqual(
    measureThroughAllocation(original, false),
  );
});
