import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RokuHostError } from "../scene/sceneGraph.types";
import {
  FlexLayoutTree,
  calculateFlexLayout,
  flexLayoutScope,
  flexLayoutStatistics,
  type LayoutInput,
  type LayoutRect,
  type LayoutStyle,
  type TextMeasure,
} from "./flexLayout";

const viewport = { width: 640, height: 360 };

function solve(run: () => Map<LayoutInput, LayoutRect>) {
  try {
    return { rects: [...run().entries()] };
  } catch (error) {
    // Old Yoga aborts on some combinations, such as a percentage margin inside
    // an auto-sized absolute parent, in fresh trees as well.
    return { error: error instanceof RokuHostError ? error.code : "yoga abort" };
  }
}

/** Yoga's cached and fresh paths can round float32 sums differently. */
function expectSameLayout(actual: ReturnType<typeof solve>, expected: ReturnType<typeof solve>) {
  expect(actual.error).toBe(expected.error);
  expect(actual.rects?.map(([input]) => input)).toEqual(expected.rects?.map(([input]) => input));
  actual.rects?.forEach(([, rect], index) => {
    const reference = expected.rects![index][1];
    for (const axis of ["x", "y", "width", "height"] as const)
      expect(Math.abs(rect[axis] - reference[axis])).toBeLessThan(1e-4);
  });
}

const values: Record<string, readonly unknown[]> = {
  width: [50, 120, "40%", "auto"],
  height: [20, 44, "50%"],
  minWidth: [30, "25%"],
  maxWidth: [80, "60%"],
  minHeight: [10],
  maxHeight: [30],
  aspectRatio: [1.5],
  flexBasis: ["50%", 40, "auto"],
  flexShrink: [0, 1],
  alignSelf: ["center", "stretch", "flex-start"],
  marginLeft: ["auto", "10%"],
  top: [4, "10%"],
  columnGap: [5],
  overflow: ["hidden"],
  flexDirection: ["row", "column", "row-reverse", "column-reverse"],
  flexWrap: ["wrap", "nowrap"],
  gap: [0, 6],
  rowGap: [4],
  padding: [3, "5%"],
  marginRight: [2, 7],
  position: ["absolute", "relative"],
  left: [5, -3],
  display: ["none", "flex"],
  flexGrow: [1, 0],
  flex: [1],
  alignItems: ["center", "baseline", "stretch", "flex-end"],
  justifyContent: ["space-between", "center"],
  borderWidth: [2],
  fontSize: [10, 16],
  color: ["red", "blue"],
  transform: [[{ scale: 1.1 }]],
};
// A few properties per node, like authored styles.
const sparse: fc.Arbitrary<LayoutStyle> = fc
  .uniqueArray(fc.constantFrom(...Object.keys(values)), { maxLength: 5 })
  .chain((keys) =>
    fc.record(Object.fromEntries(keys.map((key) => [key, fc.constantFrom(...values[key])]))),
  );
// Fixed-size absolute boxes: the nodes a calculation can start from.
const boxes: readonly LayoutStyle[] = [
  { position: "absolute", width: 120, height: 44 },
  { position: "absolute", width: 50, height: 20, overflow: "hidden" },
  { position: "absolute", width: 120, height: 20, left: 5, top: 4 },
];
const box = fc.constantFrom(...boxes);
// A box merged over random styles can still carry percentages, auto margins or
// display:none, which must keep it from being a boundary.
const styles: fc.Arbitrary<LayoutStyle> = fc.oneof(
  { weight: 2, arbitrary: sparse },
  { weight: 2, arbitrary: fc.tuple(sparse, box).map(([style, fixed]) => ({ ...style, ...fixed })) },
);
const property = fc.constantFrom(
  ...Object.entries(values).flatMap(([key, pool]) =>
    [...pool, undefined].map((value) => [key, value] as const),
  ),
);
const texts = fc.constantFrom("a", "short title", "a longer wrapping title");

type Shape = {
  readonly style: LayoutStyle;
  readonly text?: string;
  readonly children: readonly Shape[];
};
const shape: fc.Arbitrary<Shape> = fc.letrec<{ node: Shape }>((tie) => ({
  node: fc.oneof(
    { depthSize: "small", withCrossShrink: true },
    fc.record({ style: styles, text: texts, children: fc.constant<readonly Shape[]>([]) }),
    fc.record({ style: styles, children: fc.array(tie("node"), { maxLength: 4 }) }),
  ),
})).node;

/** A mutable tree whose nodes keep one layout key for their lifetime. */
type Node = { key: object; style: LayoutStyle; text?: string; children: Node[] };
const grow = (from: Shape): Node => ({
  key: {},
  style: from.style,
  text: from.text,
  children: from.children.map(grow),
});
const input = (node: Node): LayoutInput => ({
  key: node.key,
  style: node.style,
  text: node.text,
  children: node.children.map(input),
});
function nodes(node: Node, parent?: Node, result: { node: Node; parent?: Node }[] = []) {
  result.push({ node, parent });
  for (const child of node.children) nodes(child, node, result);
  return result;
}

const edit = fc.oneof(
  fc.record({ op: fc.constant("style" as const), target: fc.nat(), style: styles }),
  fc.record({ op: fc.constant("set" as const), target: fc.nat(), property }),
  fc.record({ op: fc.constant("set" as const), target: fc.nat(), property }),
  fc.record({ op: fc.constant("text" as const), target: fc.nat(), text: texts }),
  fc.record({ op: fc.constant("text" as const), target: fc.nat(), text: texts }),
  fc.record({ op: fc.constant("box" as const), target: fc.nat(), box }),
  fc.record({
    op: fc.constant("resize" as const),
    target: fc.nat(),
    width: fc.constantFrom(50, 120, 90),
    height: fc.constantFrom(20, 44, 70),
  }),
  fc.record({ op: fc.constant("insert" as const), target: fc.nat(), at: fc.nat(), child: shape }),
  fc.record({ op: fc.constant("remove" as const), target: fc.nat() }),
  fc.record({ op: fc.constant("move" as const), target: fc.nat(), at: fc.nat() }),
  fc.record({ op: fc.constant("metrics" as const), factor: fc.constantFrom(7, 9) }),
);

/**
 * Trees whose first child is a fixed-size absolute box around random content,
 * next to a sibling. Most edits land inside the box, so most calculations start
 * from it instead of the root.
 */
const boxedShapes: fc.Arbitrary<readonly Shape[]> = fc
  .tuple(
    fc.record({
      style: fc.oneof(
        box,
        fc.tuple(sparse, box).map(([style, fixed]) => ({ ...style, ...fixed })),
      ),
      children: fc.array(shape, { minLength: 1, maxLength: 4 }),
    }),
    shape,
  )
  .map(([boxed, sibling]) => [boxed, sibling]);

/** Applies edit sequences to a persistent tree and compares each result with a fresh tree. */
function sequencesMatchFreshTrees(initials: fc.Arbitrary<readonly Shape[]>, runs: number) {
  const boundarySolves = flexLayoutScope.boundarySolves;
  {
    fc.assert(
      fc.property(initials, fc.array(edit, { minLength: 1, maxLength: 12 }), (initial, edits) => {
        const tree = new FlexLayoutTree();
        const root: Node = { key: {}, style: {}, children: initial.map(grow) };
        let factor = 7;
        // Greedy word wrapping like layoutText: the width is the longest line.
        const measure: TextMeasure = (input, width) => {
          const glyph = factor * (Number(input.style.fontSize ?? 12) / 12);
          const lines: string[] = [];
          let line = "";
          for (const word of input.text!.split(" ")) {
            const candidate = line ? `${line} ${word}` : word;
            if (!line || width == null || candidate.length * glyph <= width) line = candidate;
            else {
              lines.push(line);
              line = word;
            }
          }
          lines.push(line);
          const longest = Math.max(...lines.map((value) => value.length * glyph));
          return { width: Math.min(longest, width ?? longest), height: lines.length * 14 };
        };
        // Rectangles by key after the last successful persistent solve.
        let current: Map<object, LayoutRect> | undefined;
        const check = (remeasure = false, updated?: Node) => {
          const tree_ = input(root);
          const fresh = solve(() => calculateFlexLayout(tree_, viewport, measure));
          let persistent: ReturnType<typeof solve> | undefined;
          // Style and text edits also go through the incremental update when
          // it accepts them. Its changed rectangles applied to the previous
          // ones must equal a fresh solve.
          if (updated && current && !remeasure) {
            const changed = (() => {
              try {
                return tree.update([{ ...input(updated), children: [] }], viewport, measure);
              } catch (error) {
                if (!(error instanceof RokuHostError)) return undefined;
                persistent = { error: error.code };
              }
            })();
            if (changed) {
              const rects = new Map(current);
              for (const [key, rect] of changed) rects.set(key, rect);
              persistent = {
                rects: (fresh.rects ?? []).map(([entry]) => [entry, rects.get(entry.key!)!]),
              };
            }
          }
          persistent ??= solve(() => tree.layout(tree_, viewport, measure, { remeasure }));
          expectSameLayout(persistent, fresh);
          current = fresh.rects
            ? new Map(fresh.rects.map(([entry, rect]) => [entry.key!, rect]))
            : undefined;
          return fresh.error !== "yoga abort";
        };
        try {
          if (!check()) return;
          for (const change of edits) {
            const all = nodes(root).slice(1);
            const target = "target" in change ? all[change.target % all.length] : undefined;
            if (change.op === "metrics") {
              const remeasure = change.factor !== factor;
              factor = change.factor;
              if (!check(remeasure)) return;
              continue;
            }
            if (!target) continue;
            const { node, parent } = target;
            if (change.op === "style") node.style = change.style;
            else if (change.op === "set") {
              const [key, value] = change.property;
              const { [key]: _, ...rest } = node.style;
              node.style = value === undefined ? rest : { ...rest, [key]: value };
            } else if (change.op === "box") {
              node.style = { ...node.style, ...change.box };
            } else if (change.op === "resize") {
              node.style = { ...node.style, width: change.width, height: change.height };
            } else if (change.op === "text") {
              if (node.text !== undefined) node.text = change.text;
            } else if (change.op === "insert") {
              if (node.text === undefined)
                node.children.splice(change.at % (node.children.length + 1), 0, grow(change.child));
            } else if (change.op === "remove") {
              if (parent) parent.children.splice(parent.children.indexOf(node), 1);
            } else if (parent) {
              parent.children.splice(parent.children.indexOf(node), 1);
              parent.children.splice(change.at % (parent.children.length + 1), 0, node);
            }
            if (
              !check(
                false,
                change.op === "style" ||
                  change.op === "set" ||
                  change.op === "text" ||
                  change.op === "box" ||
                  change.op === "resize"
                  ? node
                  : undefined,
              )
            )
              return;
          }
        } finally {
          tree.dispose();
        }
      }),
      // Pinned and bounded for CI. Unpinned campaigns of 350,000 sequences
      // matched fresh trees after the measurement-cache corrections.
      { numRuns: runs, seed: 20261126 },
    );
  }
  return flexLayoutScope.boundarySolves - boundarySolves;
}

describe("persistent flex layout", () => {
  it("matches a fresh Yoga tree across arbitrary sequences of edits", () => {
    const boundarySolves = sequencesMatchFreshTrees(
      shape.map((initial) => [initial]),
      Number(process.env.RUNS ?? 1500),
    );
    // Some calculations must start at fixed-size boxes even in plain trees.
    expect(boundarySolves).toBeGreaterThan(50);
    // About 2 s alone; generous for parallel full-suite runs.
  }, 600_000);

  it("matches a fresh Yoga tree when edits stay inside fixed-size boxes", () => {
    const boundarySolves = sequencesMatchFreshTrees(boxedShapes, Number(process.env.RUNS ?? 1500));
    expect(boundarySolves).toBeGreaterThan(500);
  }, 600_000);

  it("writes only changed Yoga styles and measures only changed text", () => {
    const tree = new FlexLayoutTree();
    const title = { key: {}, style: { fontSize: 16 }, text: "Title", children: [] };
    const card = (style: LayoutStyle, text = "Title") => ({
      key: tree,
      style,
      children: [{ ...title, text }],
    });
    const measure: TextMeasure = (input) => ({ width: input.text!.length * 7, height: 20 });
    const root = (style: LayoutStyle, text?: string) => ({
      key: viewport,
      style: {},
      children: [card(style, text)],
    });
    const work = () => ({ ...flexLayoutStatistics });
    const since = (before: ReturnType<typeof work>) =>
      Object.fromEntries(
        Object.entries(flexLayoutStatistics).map(([key, value]) => [
          key,
          value - before[key as keyof typeof before],
        ]),
      );
    try {
      tree.layout(root({ width: 100, borderWidth: 2, borderColor: "red" }), viewport, measure);
      let before = work();
      // Paint and transforms never reach Yoga.
      tree.layout(
        root({ width: 100, borderWidth: 2, borderColor: "white", transform: [{ scale: 1.1 }] }),
        viewport,
        measure,
      );
      expect(since(before)).toEqual({ solves: 0, measures: 0, styleWrites: 0, nodes: 0 });
      before = work();
      const resized = tree.layout(root({ width: 100, borderWidth: 4 }), viewport, measure);
      expect(since(before)).toMatchObject({ solves: 1, styleWrites: 1, nodes: 0 });
      expect([...resized.values()].at(-1)).toMatchObject({ x: 4, y: 4 });
      before = work();
      tree.layout(root({ width: 100, borderWidth: 4 }, "A new title"), viewport, measure);
      expect(since(before)).toMatchObject({ solves: 1, styleWrites: 0, nodes: 0 });
      expect(since(before).measures).toBeGreaterThan(0);
    } finally {
      tree.dispose();
    }
  });
});
