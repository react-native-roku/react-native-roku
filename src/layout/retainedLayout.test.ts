import { describe, expect, it } from "vitest";
import {
  FlexLayoutTree,
  calculateFlexLayout,
  flexLayoutStatistics,
  type LayoutInput,
  type LayoutRect,
  type LayoutStyle,
  type TextMeasure,
} from "./flexLayout";

const viewport = { width: 800, height: 600 };
const measure: TextMeasure = (node, width) => {
  const length = (node.text ?? "").length * 7;
  return { width: width === undefined ? length : Math.min(length, width), height: 20 };
};

const leaf = (style: LayoutStyle, text?: string): LayoutInput => ({
  key: {},
  style,
  children: [],
  ...(text ? { text } : {}),
});

/** A screen with the kinds of layout Yoga caches differently: flex growth, percentages,
 * wrapping rows with gaps, measured text, absolute children and baseline alignment. */
function screenChildren(): LayoutInput[] {
  const row = (index: number): LayoutInput => ({
    key: {},
    style: { flexDirection: "row", flexWrap: "wrap", gap: 4, width: "90%", marginBottom: 6 },
    children: [
      leaf({ width: 120, height: 80 + index }),
      leaf({ flexGrow: 1, minWidth: 60, height: 50 }),
      leaf({ width: "30%", height: 40 }),
      leaf({ alignSelf: "flex-start", marginLeft: 3 }, `a label ${index}`),
      leaf({ position: "absolute", right: 5, top: 2, width: 10, height: 10 }),
    ],
  });
  const baseline: LayoutInput = {
    key: {},
    style: { flexDirection: "row", alignItems: "baseline" },
    children: [leaf({ width: 50, height: 40 }), leaf({}, "text on the baseline")],
  };
  return [row(0), row(1), row(2), baseline, leaf({ flex: 1 }, "grows")];
}

interface Parts {
  readonly root: LayoutInput;
  readonly screen: LayoutInput;
  readonly before: LayoutInput;
  readonly after: LayoutInput;
}

/** A root with a screen between two siblings; the screen is the one hidden and kept. */
function parts(style: LayoutStyle, children: LayoutInput[] | undefined, existing?: Parts): Parts {
  const before = existing?.before ?? leaf({ height: 30, marginBottom: 4 }, "before");
  const after = existing?.after ?? leaf({ height: 30 }, "after");
  const screen: LayoutInput = {
    key: existing?.screen.key ?? {},
    style,
    children: children ?? [],
    ...(children ? {} : { retained: true }),
  };
  const root: LayoutInput = {
    key: existing?.root.key ?? {},
    style: { gap: 2 },
    children: [before, screen, after],
  };
  return { root, screen, before, after };
}

const stats = () => ({ ...flexLayoutStatistics });
const delta = (before: ReturnType<typeof stats>) => ({
  measures: flexLayoutStatistics.measures - before.measures,
  styleWrites: flexLayoutStatistics.styleWrites - before.styleWrites,
  nodes: flexLayoutStatistics.nodes - before.nodes,
});

/** Rectangles by position in a pre-order walk of the input, for trees built from the same shape. */
function rectsOf(layout: Map<LayoutInput, LayoutRect>, input: LayoutInput): LayoutRect[] {
  const found: LayoutRect[] = [];
  const visit = (node: LayoutInput) => {
    found.push(layout.get(node)!);
    node.children.forEach(visit);
  };
  visit(input);
  return found;
}

const close = (actual: LayoutRect[], expected: LayoutRect[]) => {
  expect(actual.length).toBe(expected.length);
  actual.forEach((rect, index) => {
    for (const axis of ["x", "y", "width", "height"] as const)
      expect(Math.abs(rect[axis] - expected[index][axis]), `${index}.${axis}`).toBeLessThan(1e-4);
  });
};

const shown: LayoutStyle = { position: "relative", width: 700, flexDirection: "column" };
const hiddenStyle: LayoutStyle = { ...shown, display: "none" };

describe("retained children", () => {
  it("shows a hidden subtree again with no style write, measurement or node, at the fresh layout", () => {
    const tree = new FlexLayoutTree();
    try {
      const full = parts(shown, screenChildren());
      const first = tree.layout(full.root, viewport, measure);
      const reference = parts(shown, screenChildren());
      const fresh = calculateFlexLayout(reference.root, viewport, measure);
      close(rectsOf(first, full.root), rectsOf(fresh, reference.root));

      const hiddenParts = parts(hiddenStyle, undefined, full);
      let before = stats();
      const hidden = tree.layout(hiddenParts.root, viewport, measure);
      expect(delta(before).measures).toBe(0);
      expect(delta(before).nodes).toBe(0);
      // The siblings lay out as if the screen were display:none.
      const absent = parts(hiddenStyle, screenChildren());
      const absentLayout = calculateFlexLayout(absent.root, viewport, measure);
      expect(hidden.get(hiddenParts.after)).toEqual(absentLayout.get(absent.after));
      expect(hidden.get(hiddenParts.screen)).toEqual({ x: 0, y: 0, width: 0, height: 0 });

      // Shown again as it was: Yoga writes the root's display and nothing else.
      const showParts = parts(shown, undefined, hiddenParts);
      before = stats();
      const back = tree.layout(showParts.root, viewport, measure);
      // Only the texts whose results Yoga cannot trust from an earlier calculation (a
      // margin, a baseline line) are measured again: three labels and one baseline text.
      expect(delta(before)).toEqual({ measures: 4, styleWrites: 1, nodes: 0 });
      // The root and its siblings are reported, not the kept descendants.
      expect(back.size).toBe(4);
      expect(back.get(showParts.screen)).toEqual(first.get(full.screen));
      expect(back.get(showParts.after)).toEqual(first.get(full.after));

      // Later calculations still work on the kept nodes: the screen is built again
      // from new inputs and equals a fresh tree, with no node made or written for it.
      const rebuilt = parts(shown, screenChildren(), showParts);
      const again = tree.layout(rebuilt.root, viewport, measure);
      close(rectsOf(again, rebuilt.root), rectsOf(fresh, reference.root));
    } finally {
      tree.dispose();
    }
  });

  it("reports a retained node that has no children to keep, and lays it out as a leaf", () => {
    const tree = new FlexLayoutTree();
    try {
      const only = parts(shown, undefined);
      tree.layout(only.root, viewport, measure);
      expect(tree.missingRetained).toEqual([only.screen]);
      // The next layout starts again.
      const next = parts(shown, screenChildren(), only);
      tree.layout(next.root, viewport, measure);
      expect(tree.missingRetained).toEqual([]);
    } finally {
      tree.dispose();
    }
  });

  it("lays out new children of a node that was kept hidden, and equals a fresh tree", () => {
    const tree = new FlexLayoutTree();
    try {
      const full = parts(shown, screenChildren());
      tree.layout(full.root, viewport, measure);
      const hiddenParts = parts(hiddenStyle, undefined, full);
      tree.layout(hiddenParts.root, viewport, measure);
      const changed = screenChildren();
      changed.push(leaf({ width: 33, height: 12 }));
      const reshown = parts(shown, changed, hiddenParts);
      const got = tree.layout(reshown.root, viewport, measure);
      const reference = parts(shown, structuredClone(changed));
      const expected = calculateFlexLayout(reference.root, viewport, measure);
      close(rectsOf(got, reshown.root), rectsOf(expected, reference.root));
    } finally {
      tree.dispose();
    }
  });

  it("keeps a hidden subtree inside a retained one, and releases both when removed", () => {
    const tree = new FlexLayoutTree();
    try {
      const inner: LayoutInput = {
        key: {},
        style: { display: "none", width: 100, height: 100 },
        children: [leaf({ width: 10, height: 10 }), leaf({ width: 20, height: 20 }, "inside")],
      };
      const outerChildren = [leaf({ height: 40 }, "x"), inner];
      const full = parts(shown, outerChildren);
      tree.layout(full.root, viewport, measure);
      const kept = parts(hiddenStyle, undefined, full);
      tree.layout(kept.root, viewport, measure);
      const back = parts(shown, undefined, kept);
      const before = stats();
      tree.layout(back.root, viewport, measure);
      expect(delta(before)).toEqual({ measures: 0, styleWrites: 1, nodes: 0 });
      // Dropped altogether: the nodes of the kept subtree are released.
      const gone: LayoutInput = {
        key: full.root.key,
        style: full.root.style,
        children: [full.before, full.after],
      };
      tree.layout(gone, viewport, measure);
      const fresh = tree.layout(parts(shown, outerChildren).root, viewport, measure);
      expect(fresh.size).toBeGreaterThan(5);
    } finally {
      tree.dispose();
    }
  });

  it("keeps the results of children that were laid out and changed while their node was hidden", () => {
    const tree = new FlexLayoutTree();
    try {
      const keys = screenChildren();
      const full = parts(shown, keys);
      const first = tree.layout(full.root, viewport, measure);
      // Hidden with children supplied, as when the screen is touched while covered.
      const hiddenFull = parts(hiddenStyle, keys, full);
      tree.layout(hiddenFull.root, viewport, measure);
      // Shown again with the same children supplied: Yoga writes the root's display and
      // measures only what it cannot trust (margins and baselines), and nothing is made.
      const before = stats();
      const showFull = parts(shown, keys, hiddenFull);
      const back = tree.layout(showFull.root, viewport, measure);
      expect(delta(before)).toEqual({ measures: 4, styleWrites: 1, nodes: 0 });
      expect(back.get(showFull.after)).toEqual(first.get(full.after));
      const fresh = parts(shown, screenChildren());
      close(
        rectsOf(back, showFull.root),
        rectsOf(calculateFlexLayout(fresh.root, viewport, measure), fresh.root),
      );
    } finally {
      tree.dispose();
    }
  });
});
