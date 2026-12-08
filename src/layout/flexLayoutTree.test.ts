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
      // Old Yoga reports Infinity or NaN for some space-around layouts, in fresh trees too.
      if (!Object.is(rect[axis], reference[axis]))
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
  justifyContent: ["space-between", "center", "flex-end", "space-around"],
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
// Fixed-size boxes: the nodes a calculation can start from. The in-flow ones
// include shrinkable and growing boxes, margins and a clipped box.
const boxes: readonly LayoutStyle[] = [
  { position: "absolute", width: 120, height: 44 },
  { position: "absolute", width: 50, height: 20, overflow: "hidden" },
  { position: "absolute", width: 120, height: 20, left: 5, top: 4 },
  { width: 120, height: 44 },
  { width: 50, height: 20, flexShrink: 0, overflow: "hidden" },
  { width: 50, height: 44, flexShrink: 1 },
  { width: 50, height: 20, flexGrow: 1 },
  { width: 120, height: 20, marginLeft: 5, marginTop: 3 },
  { width: 40, height: 44, alignSelf: "center" },
  { width: 40, height: 30, alignSelf: "baseline" },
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
const boxedNode: fc.Arbitrary<Shape> = fc.record({
  style: fc.oneof(
    box,
    fc.tuple(sparse, box).map(([style, fixed]) => ({ ...style, ...fixed })),
  ),
  children: fc.array(shape, { minLength: 1, maxLength: 4 }),
});
const boxedShapes: fc.Arbitrary<readonly Shape[]> = fc
  .tuple(boxedNode, shape)
  .map(([boxed, sibling]) => [boxed, sibling]);

/**
 * A row or column container of fixed-size boxes and other nodes, with the
 * flow, alignment, wrapping and gaps of authored styles. Siblings sit before
 * and after the boxes, so edits inside a box move or resize what surrounds it.
 */
const containerShapes: fc.Arbitrary<readonly Shape[]> = fc
  .record({
    style: fc.tuple(
      sparse,
      fc.constantFrom("row", "column", "row-reverse", "column-reverse"),
      fc.constantFrom("flex-start", "center", "flex-end", "space-between", "space-around"),
      fc.constantFrom("stretch", "center", "flex-start", "flex-end", "baseline"),
      fc.constantFrom(undefined, "wrap"),
      fc.constantFrom(undefined, 0, 6),
    ),
    children: fc.array(fc.oneof(boxedNode, shape), { minLength: 2, maxLength: 5 }),
  })
  .map(({ style: [style, flexDirection, justifyContent, alignItems, flexWrap, gap], children }) => [
    {
      style: {
        ...style,
        flexDirection,
        justifyContent,
        alignItems,
        ...(flexWrap ? { flexWrap } : {}),
        ...(gap === undefined ? {} : { gap }),
      },
      children,
    },
  ]);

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

/** The limit of a test only ends a hang: these do a fixed amount of work whatever the load. */
const hangLimit = 600_000;

describe("persistent flex layout", () => {
  it(
    "matches a fresh Yoga tree across arbitrary sequences of edits",
    () => {
      const boundarySolves = sequencesMatchFreshTrees(
        shape.map((initial) => [initial]),
        1500,
      );
      // Some calculations must start at fixed-size boxes even in plain trees.
      expect(boundarySolves).toBeGreaterThan(50);
      // About 2 s alone. The limit guards against a hang; what is checked is the work done,
      // which does not depend on how busy the machine is.
    },
    hangLimit,
  );

  it(
    "matches a fresh Yoga tree for fixed-size boxes among siblings in rows and columns",
    () => {
      const boundarySolves = sequencesMatchFreshTrees(containerShapes, 1500);
      expect(boundarySolves).toBeGreaterThan(300);
    },
    hangLimit,
  );

  it(
    "matches a fresh Yoga tree for text without margins under changing ancestors",
    () => {
      // The layout marks only text with a margin dirty in every calculation, so
      // these trees are mostly text whose cached measurements Yoga keeps.
      const unmargined = (style: LayoutStyle) =>
        Object.fromEntries(
          Object.entries(style).filter(([key]) => !key.startsWith("margin")),
        ) as LayoutStyle;
      const leaf: fc.Arbitrary<Shape> = fc.record({
        style: styles.map(unmargined),
        text: texts,
        children: fc.constant<readonly Shape[]>([]),
      });
      const textTree = fc.letrec<{ node: Shape }>((tie) => ({
        node: fc.oneof(
          { depthSize: "small", withCrossShrink: true },
          leaf,
          leaf,
          fc.record({
            style: styles,
            children: fc.array(tie("node"), { minLength: 1, maxLength: 4 }),
          }),
        ),
      })).node;
      sequencesMatchFreshTrees(fc.array(textTree, { minLength: 1, maxLength: 4 }), 1500);
    },
    hangLimit,
  );

  it(
    "matches a fresh Yoga tree when edits stay inside fixed-size boxes",
    () => {
      const boundarySolves = sequencesMatchFreshTrees(boxedShapes, 1500);
      expect(boundarySolves).toBeGreaterThan(500);
    },
    hangLimit,
  );

  describe("keeps the layouts of fresh trees that old Yoga makes depend on history", () => {
    // Wrap words like layoutText: the width is the longest line.
    const measure: TextMeasure = (input, width) => {
      const lines: string[] = [];
      let line = "";
      for (const word of input.text!.split(" ")) {
        const candidate = line ? `${line} ${word}` : word;
        if (!line || width == null || candidate.length * 7 <= width) line = candidate;
        else {
          lines.push(line);
          line = word;
        }
      }
      lines.push(line);
      const longest = Math.max(...lines.map((value) => value.length * 7));
      return { width: Math.min(longest, width ?? longest), height: lines.length * 14 };
    };
    const abs = { position: "absolute", width: 120, height: 44 };
    /** Lays out each step in one persistent tree and in fresh trees. */
    function steps(
      build: (
        n: (
          name: string,
          style: LayoutStyle,
          children?: LayoutInput[],
          text?: string,
        ) => LayoutInput,
      ) => LayoutInput[],
    ) {
      const keys = new Map<string, object>();
      const n = (
        name: string,
        style: LayoutStyle,
        children: LayoutInput[] = [],
        text?: string,
      ): LayoutInput => {
        if (!keys.has(name)) keys.set(name, {});
        return { key: keys.get(name)!, style, children, ...(text === undefined ? {} : { text }) };
      };
      const tree = new FlexLayoutTree();
      try {
        for (const input of build(n)) {
          const persistent = solve(() => tree.layout(input, viewport, measure));
          expect(persistent.error).toBeUndefined();
          expectSameLayout(
            persistent,
            solve(() => calculateFlexLayout(input, viewport, measure)),
          );
        }
      } finally {
        tree.dispose();
      }
    }

    it("restarts wrapped percentages from their authored values", () => {
      // A node leaves a wrapping container with gaps, and a percentage minimum
      // width settles at a different value than in a fresh tree.
      steps((n) => {
        const row = (grown: boolean) =>
          n("root", {}, [
            n("c", { flexDirection: "row", flexWrap: "wrap", gap: 6 }, [
              n("p", { minWidth: "25%" }, [
                n(
                  "t",
                  { width: "auto", maxWidth: 80, position: "absolute" },
                  [],
                  "a longer wrapping title",
                ),
              ]),
              n("a", grown ? { width: 120, height: 20, marginLeft: 5, marginTop: 3 } : abs, [
                n("x", {}, [], "a"),
              ]),
            ]),
          ]);
        return [row(false), row(true)];
      });
      steps((n) => {
        const row = (box: boolean) =>
          n("root", {}, [
            n("c", { flexDirection: "row", flexWrap: "wrap", gap: 6 }, [
              n("t", { maxHeight: 30, marginLeft: "auto", width: "40%" }, [], "a"),
              n(
                "f",
                box
                  ? { flex: 1, width: 50, height: 20, alignSelf: "center", flexShrink: 0 }
                  : { flex: 1, width: 40, height: 44, alignSelf: "center" },
                [
                  n("g", {
                    minWidth: "25%",
                    aspectRatio: 1.5,
                    borderWidth: 2,
                    width: 50,
                    height: 44,
                    flexShrink: 1,
                  }),
                ],
              ),
            ]),
          ]);
        return [row(false), row(true)];
      });
    });

    it("measures text again when an ancestor's size changes", () => {
      // A growing wrapped title keeps the width Yoga's measurement cache
      // computed for a narrower line unless it is measured again.
      steps((n) => {
        const screen = (grown: boolean) =>
          n("root", {}, [
            n(
              "f",
              {
                padding: 3,
                maxWidth: 80,
                width: 50,
                height: 20,
                flexShrink: 0,
                overflow: "hidden",
              },
              [
                n(
                  "g",
                  grown
                    ? { alignItems: "center", borderWidth: 2, width: 50, height: 20, flexGrow: 1 }
                    : { alignItems: "center", borderWidth: 2 },
                  [
                    n("h", {}, [
                      n("t", { top: 4, flexGrow: 1, marginRight: 7 }, [], "short title"),
                    ]),
                  ],
                ),
              ],
            ),
          ]);
        return [screen(false), screen(true)];
      });
    });

    it("reads a baseline from freshly laid out descendants", () => {
      // An aspect-ratio box shrinks its child after the child was measured.
      steps((n) => {
        const row = (inserted: boolean) =>
          n("root", {}, [
            n("c", { flexDirection: "row", alignItems: "baseline" }, [
              ...(inserted
                ? [n("i", { width: 40, height: 44, alignSelf: "center" }, [], "a")]
                : []),
              n("r", { aspectRatio: 1.5 }, [
                n("t", { width: 50, height: 44, flexShrink: 1 }, [], "a"),
              ]),
              n("w", {}, [], "a"),
            ]),
          ]);
        return [row(false), row(true)];
      });
      // The first child of a baseline item is display:none and its children
      // were reordered.
      steps((n) => {
        const row = (moved: boolean, boxed: boolean) =>
          n("root", {}, [
            n("c", { flexDirection: "row", alignItems: "baseline", ...(boxed ? abs : {}) }, [
              n("b", { width: 50, height: 20, flexShrink: 0, overflow: "hidden" }, [
                n("h", { display: "none" }, [
                  n(
                    "m",
                    {},
                    moved
                      ? [n("t", {}, [], "a"), n("p", abs, [], "a"), n("q", abs, [], "a")]
                      : [n("p", abs, [], "a"), n("q", abs, [], "a"), n("t", {}, [], "a")],
                  ),
                ]),
                n("e", abs),
              ]),
              n("w", { width: 50 }, [], "a"),
            ]),
          ]);
        return [row(false, false), row(true, false), row(true, true)];
      });
    });
  });

  it("lays out from the root when a fixed box sits under baseline alignment", () => {
    // A baseline-aligned row takes each item's position from its first
    // child's baseline, so a box's contents can move the box itself. Yoga
    // sizes a row as a baseline line when any in-flow child aligns by
    // baseline, so a sibling's alignment also keeps the box from being fixed.
    const baseline: LayoutStyle = { alignSelf: "baseline" };
    const cases: readonly {
      row: LayoutStyle;
      box: LayoutStyle;
      other: LayoutStyle;
      boundary: boolean;
    }[] = [
      { row: { alignItems: "baseline" }, box: {}, other: baseline, boundary: false },
      { row: {}, box: { alignSelf: "baseline" }, other: baseline, boundary: false },
      { row: {}, box: {}, other: baseline, boundary: false },
      { row: {}, box: {}, other: {}, boundary: true },
    ];
    for (const { row, box: boxStyle, other, boundary } of cases) {
      const tree = new FlexLayoutTree();
      const keys = { row: {}, box: {}, title: {}, other: {} };
      const measure: TextMeasure = (input) => ({
        width: 50,
        height: input.text!.length > 1 ? 40 : 14,
      });
      const build = (title: string): LayoutInput => ({
        key: viewport,
        style: {},
        children: [
          {
            key: keys.row,
            style: { flexDirection: "row", ...row },
            children: [
              {
                key: keys.box,
                style: { width: 90, height: 60, ...boxStyle },
                children: [{ key: keys.title, style: {}, text: title, children: [] }],
              },
              { key: keys.other, style: other, text: "a", children: [] },
            ],
          },
        ],
      });
      try {
        tree.layout(build("a"), viewport, measure);
        const boundarySolves = flexLayoutScope.boundarySolves;
        const rects = tree.layout(build("a longer title"), viewport, measure);
        const fresh = calculateFlexLayout(build("a longer title"), viewport, measure);
        expectSameLayout({ rects: [...rects.entries()] }, { rects: [...fresh.entries()] });
        // Only without baseline alignment does the edit stay inside the box.
        expect(flexLayoutScope.boundarySolves - boundarySolves).toBe(boundary ? 1 : 0);
      } finally {
        tree.dispose();
      }
    }
  });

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
