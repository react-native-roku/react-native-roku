import { createElement as h, memo, type ReactNode } from "react";
import { expect, it } from "vitest";
import { flexLayoutStatistics } from "../layout/flexLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { normalizedSnapshot, recordingRasters } from "./incrementalCommit.fixture";
import { NativeInput } from "./NativeInput";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Pressable, ScrollViewLayer, Text, View } from "./primitives";
import { fieldPlanStatistics } from "./root/fieldWalk";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

const textProvider = (scene: RecordingSceneGraph) => ({
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  fontAsset: () => "fixture:/regular.ttf",
  preparedFieldFont: () => scene.root,
  readRetainedFontLineHeight: () => 20,
});

interface RowsProps {
  readonly prefix: string;
  readonly rows: number;
  readonly label?: string;
  readonly onLayout?: (event: unknown) => void;
  /** The index of the focused card: only that card changes. */
  readonly focus?: number;
  /** Scrolls the rows, which moves every card and nothing else about it. */
  readonly scroll?: number;
}

interface CardProps {
  readonly prefix: string;
  readonly row: number;
  readonly column: number;
  readonly label: string;
  readonly focused: boolean;
}

/** A bordered tile with a tracked title and a label. Memoized, as a catalog's cards are. */
const Card = memo(function Card({ prefix, row, column, label, focused }: CardProps) {
  return h(
    Pressable,
    {
      nativeID: `${prefix}-card-${row}-${column}`,
      style: {
        width: 180,
        height: 200,
        marginRight: 10,
        borderWidth: 3,
        borderRadius: 8,
        borderColor: focused ? "#ffffff" : "#303040",
        transform: [{ scale: focused ? 1.08 : 1 }],
      },
    },
    h(View, { style: { width: 168, height: 120, backgroundColor: "#444444" } }),
    h(
      Text,
      {
        nativeID: `${prefix}-title-${row}-${column}`,
        numberOfLines: 1,
        style: { width: 168, fontSize: 18, letterSpacing: 1 },
      },
      `Title ${row} ${column}`,
    ),
    h(
      Text,
      { nativeID: `${prefix}-label-${row}-${column}`, style: { width: 168 } },
      `${label} ${row}`,
    ),
    // Badges, as a catalog card has: the subtree is large enough to be kept on its own.
    h(
      View,
      { style: { flexDirection: "row", height: 12 } },
      ...Array.from({ length: 16 }, (_, index) =>
        h(View, { key: index, style: { width: 12, height: 12, marginRight: 2 } }),
      ),
    ),
  );
});

/** A screen's worth of cards. Memoized, as a kept screen is, so React does not touch it
 * unless its props change; a change of `focus` renders it again but not its other cards. */
const Rows = memo(function Rows({
  prefix,
  rows,
  label = "Label",
  onLayout,
  focus,
  scroll = 0,
}: RowsProps) {
  const out: ReactNode[] = [];
  for (let r = 0; r < rows; r++) {
    const cards: ReactNode[] = [];
    for (let c = 0; c < 6; c++)
      cards.push(
        h(Card, { key: c, prefix, row: r, column: c, label, focused: focus === r * 6 + c }),
      );
    out.push(
      h(
        View,
        {
          key: r,
          nativeID: `${prefix}-row-${r}`,
          style: { flexDirection: "row", height: 220, marginBottom: 8 },
          ...(r === 0 ? { onLayout } : {}),
        },
        ...cards,
      ),
    );
  }
  return h(
    ScrollViewLayer,
    {
      nativeID: `${prefix}-rows`,
      scrollTranslation: [0, -scroll],
      style: { flex: 1 },
    },
    ...out,
  );
});

interface AppProps {
  /** The screen is display:none. */
  readonly hidden: boolean;
  /** A page above it, as large as the screen. */
  readonly title?: boolean;
  readonly rows?: number;
  readonly label?: string;
  /** A sibling that is laid out in flow, so the screen's size counts. */
  readonly sibling?: number;
  /** The width of the whole screen area. */
  readonly width?: number;
  /** A small widget beside the kept screen, to change structure elsewhere. */
  readonly badge?: boolean;
  readonly onLayout?: (event: unknown) => void;
  readonly focus?: number;
  readonly scroll?: number;
  /** Moves the whole screen area, and with it where a kept screen is. */
  readonly shift?: number;
  /** Scales the whole screen area: what was kept is the wrong size on screen. */
  readonly zoom?: number;
  readonly extraStyle?: Record<string, unknown>;
}

let host: NativeHostContextValue | undefined;
const Probe = () => {
  host = useNativeHost();
  return null;
};
/** Moving a kept screen shifts its placements by as much, which differs from a fresh sum in the last bits. */
const rounded = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_key, entry) =>
    typeof entry === "number" ? Math.round(entry * 1e6) / 1e6 : entry,
  );
const placementsOf = (ids: readonly string[]) =>
  ids.map((id) => {
    const placement = host?.placement(id);
    return (
      placement &&
      rounded({
        id,
        local: placement.local,
        global: placement.global,
        visible: placement.visible,
        accessibilityHidden: placement.accessibilityHidden,
      })
    );
  });

const app = (props: AppProps) =>
  h(
    View,
    {
      nativeID: "area",
      style: {
        width: props.width ?? 1920,
        height: 1080,
        ...(props.shift || props.zoom
          ? { transform: [{ translateX: props.shift ?? 0 }, { scale: props.zoom ?? 1 }] }
          : {}),
      },
    },
    h(Probe),
    h(
      View,
      {
        nativeID: "home",
        style: {
          position: "absolute",
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          ...(props.hidden ? { display: "none" } : {}),
          ...props.extraStyle,
        },
      },
      h(Rows, {
        prefix: "h",
        rows: props.rows ?? 4,
        label: props.label,
        onLayout: props.onLayout,
        focus: props.focus,
        scroll: props.scroll,
      }),
    ),
    props.sibling ? h(View, { nativeID: "flow", style: { height: props.sibling } }) : null,
    props.badge ? h(View, { nativeID: "badge", style: { width: 40, height: 40 } }) : null,
    props.title
      ? h(
          View,
          {
            nativeID: "titlepage",
            style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
          },
          h(Rows, { prefix: "t", rows: 4 }),
        )
      : null,
  );

function mount() {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const rasters = recordingRasters();
  const root = createNativeRoot(scene, {
    viewport: { width: 1920, height: 1080 },
    input,
    graphics: { effects: true, composedMasks: true },
    textRaster: rasters.provider,
    text: textProvider(scene),
  });
  const render = async (props: AppProps) => {
    root.render(app(props));
    for (let index = 0; index < 4; index++) {
      await root.whenCommitted();
      root.flush();
    }
  };
  /** What one render cost: Yoga work, planning, native writes and bitmaps asked for. */
  const cost = async (props: AppProps) => {
    const flex = { ...flexLayoutStatistics },
      plans = { ...fieldPlanStatistics },
      writes = scene.operations.length,
      acquired = rasters.acquired;
    await render(props);
    return {
      solves: flexLayoutStatistics.solves - flex.solves,
      styleWrites: flexLayoutStatistics.styleWrites - flex.styleWrites,
      measures: flexLayoutStatistics.measures - flex.measures,
      nodes: flexLayoutStatistics.nodes - flex.nodes,
      plans: fieldPlanStatistics.plans - plans.plans,
      visited: fieldPlanStatistics.visited - plans.visited,
      sparse: fieldPlanStatistics.sparse - plans.sparse,
      revived: fieldPlanStatistics.revived - plans.revived,
      mismatched: fieldPlanStatistics.mismatched - plans.mismatched,
      structuralEdits: fieldPlanStatistics.structuralEdits - plans.structuralEdits,
      writes: scene.operations.slice(writes).filter((op) => op.operation === "set").length,
      acquired: rasters.acquired - acquired,
    };
  };
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  const dispose = () => {
    root.unmount();
    input.dispose();
  };
  return { scene, input, rasters, root, render, cost, node, dispose };
}

/** What can be seen: a hidden node's descendants keep the fields of when it was shown. */
function visibleTree(scene: RecordingSceneGraph): unknown {
  const prune = (node: { fields?: Record<string, unknown>; children?: unknown[] }): unknown => ({
    ...node,
    children:
      node.fields?.visible === false
        ? []
        : (node.children ?? []).map((child) => prune(child as never)),
  });
  return prune(normalizedSnapshot(scene, true) as never);
}

/** The native tree of a screen rendered from scratch. */
async function fresh(props: AppProps) {
  const f = mount();
  try {
    await f.render(props);
    return visibleTree(f.scene);
  } finally {
    f.dispose();
  }
}

/** The placements of a screen rendered from scratch. */
async function freshPlacements(props: AppProps, ids: readonly string[]) {
  const f = mount();
  try {
    await f.render(props);
    return placementsOf(ids);
  } finally {
    f.dispose();
  }
}

/** The size of the screen in nodes, so a cost that does not grow with it can be told. */
const sizes = [3, 10] as const;

it("reveals an unchanged screen at a cost that does not grow with its size", async () => {
  const costs = [];
  for (const rows of sizes) {
    const f = mount();
    try {
      await f.render({ hidden: false, rows });
      await f.render({ hidden: true, rows, title: true });
      const back = await f.cost({ hidden: false, rows });
      const nodes = f.scene.nodes.size;
      costs.push({ rows, nodes, back });
      // One style write (the root's display) and one solve; no node of the
      // screen was made, measured, planned, written or drawn.
      expect(back.styleWrites, `${rows} rows`).toBeLessThanOrEqual(2);
      expect(back.nodes).toBe(0);
      expect(back.measures).toBe(0);
      expect(back.visited).toBeLessThanOrEqual(4);
      expect(back.revived).toBeGreaterThanOrEqual(1);
      expect(back.acquired).toBe(0);
      expect(back.writes).toBeLessThanOrEqual(2);
      expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows }));
    } finally {
      f.dispose();
    }
  }
  // A screen three times the size costs the same.
  expect(costs[1].nodes).toBeGreaterThan(costs[0].nodes * 2.5);
  expect(costs[1].back.visited).toBe(costs[0].back.visited);
  expect(costs[1].back.styleWrites).toBe(costs[0].back.styleWrites);
});

it("reveals it while a page above it is removed, without planning the kept screen", async () => {
  for (const rows of sizes) {
    const f = mount();
    try {
      await f.render({ hidden: false, rows });
      await f.render({ hidden: true, rows, title: true });
      const back = await f.cost({ hidden: false, rows });
      // The removed page costs nothing to plan, and the screen below is applied as it was.
      expect(back.plans).toBe(1);
      expect(back.visited).toBeLessThanOrEqual(4);
      expect(back.styleWrites).toBeLessThanOrEqual(2);
      expect(back.measures).toBe(0);
      expect(back.nodes).toBe(0);
      expect(back.acquired).toBe(0);
      expect(back.writes).toBeLessThanOrEqual(2);
      expect(f.scene.nodes.size).toBeGreaterThan(rows * 6 * 4);
      expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows }));
    } finally {
      f.dispose();
    }
  }
});

it("reveals it while an unrelated screen stays: the large page that stays is not planned again", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 8 });
    await f.render({ hidden: true, rows: 8, title: true });
    const back = await f.cost({ hidden: false, rows: 8, title: true });
    // Showing the screen changes its root's display; the page above is clean.
    if (planned) expect(back.visited).toBeLessThanOrEqual(6);
    if (planned) expect(back.styleWrites).toBeLessThanOrEqual(2);
    if (planned) expect(back.measures).toBe(0);
    if (planned) expect(back.acquired).toBe(0);
    if (planned) expect(back.writes).toBeLessThanOrEqual(2);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 8, title: true }));
  } finally {
    f.dispose();
  }
});

it("does not plan or lay out a large clean part when something small changes elsewhere", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 8 });
    const added = await f.cost({ hidden: false, rows: 8, badge: true });
    // A structural change next to a screen of several hundred nodes.
    expect(f.scene.nodes.size).toBeGreaterThan(240);
    expect(added.visited).toBeLessThanOrEqual(8);
    expect(added.measures).toBe(0);
    expect(added.nodes).toBe(1);
    expect(added.acquired).toBe(0);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 8, badge: true }));
    const removed = await f.cost({ hidden: false, rows: 8 });
    expect(removed.visited).toBeLessThanOrEqual(8);
    expect(removed.measures).toBe(0);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 8 }));
  } finally {
    f.dispose();
  }
});

it("lays out and plans what changed while the screen was hidden, as a fresh render does", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 4 });
    await f.render({ hidden: true, rows: 4, title: true });
    // Text, then structure, change under the hidden root.
    await f.render({ hidden: true, rows: 4, title: true, label: "Changed" });
    await f.render({ hidden: true, rows: 5, title: true, label: "Changed" });
    await f.render({ hidden: false, rows: 5, label: "Changed" });
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 5, label: "Changed" }));
    // And once more unchanged: hidden, then shown again at no cost.
    await f.render({ hidden: true, rows: 5, label: "Changed", title: true });
    const back = await f.cost({ hidden: false, rows: 5, label: "Changed" });
    if (planned) expect(back.measures).toBe(0);
    if (planned) expect(back.visited).toBeLessThanOrEqual(4);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 5, label: "Changed" }));
  } finally {
    f.dispose();
  }
});

it("lays out a screen whose area was resized while it was hidden at the new size", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 4 });
    await f.render({ hidden: true, rows: 4, title: true });
    await f.render({ hidden: true, rows: 4, title: true, width: 1500 });
    await f.render({ hidden: false, rows: 4, width: 1500 });
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 4, width: 1500 }));
    // The root's own style changed while hidden.
    await f.render({ hidden: true, rows: 4, title: true, width: 1500 });
    await f.render({ hidden: true, rows: 4, title: true, width: 1500, extraStyle: { left: 100 } });
    await f.render({ hidden: false, rows: 4, width: 1500, extraStyle: { left: 100 } });
    expect(visibleTree(f.scene)).toEqual(
      await fresh({ hidden: false, rows: 4, width: 1500, extraStyle: { left: 100 } }),
    );
    // A change of the root's size style that a kept plan cannot cover.
    await f.render({ hidden: true, rows: 4, extraStyle: { left: 100 }, width: 1500 });
    await f.render({
      hidden: false,
      rows: 4,
      width: 1500,
      extraStyle: { left: 100, paddingLeft: 30 },
    });
    expect(visibleTree(f.scene)).toEqual(
      await fresh({
        hidden: false,
        rows: 4,
        width: 1500,
        extraStyle: { left: 100, paddingLeft: 30 },
      }),
    );
  } finally {
    f.dispose();
  }
});

it("moves a shown screen's siblings as if it were display:none while it is hidden", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 4, sibling: 30 });
    await f.render({ hidden: true, rows: 4, sibling: 30, title: true });
    const kept = ["area", "flow"].map((id) => ({ ...f.node(id).fields }));
    await f.render({ hidden: true, rows: 4, sibling: 30 });
    expect(["area", "flow"].map((id) => ({ ...f.node(id).fields }))).toEqual(kept);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: true, rows: 4, sibling: 30 }));
    await f.render({ hidden: false, rows: 4, sibling: 30 });
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 4, sibling: 30 }));
  } finally {
    f.dispose();
  }
});

it("keeps a screen hidden inside a hidden screen, and shows each unchanged", async () => {
  const fill = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 } as const;
  // Elements made once, as a kept screen's are: React leaves them alone unless they change.
  const rowsA = h(Rows, { prefix: "a", rows: 3 });
  const rowsB = h(Rows, { prefix: "b", rows: 3, label: "Inner" });
  const inners = [false, true].map((hidden) =>
    h(
      View,
      { nativeID: "inner", style: { ...fill, ...(hidden ? { display: "none" } : {}) } },
      rowsB,
    ),
  );
  const outerStyles = [false, true].map((hidden) => ({
    ...fill,
    ...(hidden ? { display: "none" } : {}),
  }));
  const areaStyle = { width: 1920, height: 1080 };
  const extraNode = h(View, { nativeID: "x", style: { width: 5, height: 5 } });
  const nested = (outerHidden: boolean, innerHidden: boolean, extra = false) =>
    h(
      View,
      { nativeID: "area", style: areaStyle },
      h(
        View,
        { nativeID: "outer", style: outerStyles[Number(outerHidden)] },
        rowsA,
        inners[Number(innerHidden)],
      ),
      extra ? extraNode : null,
    );
  const f = mount();
  const render = async (element: ReactNode) => {
    f.root.render(element);
    for (let index = 0; index < 4; index++) {
      await f.root.whenCommitted();
      f.root.flush();
    }
  };
  const snapshotOf = async (element: ReactNode) => {
    const g = mount();
    try {
      g.root.render(element);
      for (let index = 0; index < 4; index++) {
        await g.root.whenCommitted();
        g.root.flush();
      }
      return visibleTree(g.scene);
    } finally {
      g.dispose();
    }
  };
  try {
    await render(nested(false, false));
    await render(nested(false, true));
    expect(visibleTree(f.scene)).toEqual(await snapshotOf(nested(false, true)));
    await render(nested(true, true));
    expect(visibleTree(f.scene)).toEqual(await snapshotOf(nested(true, true)));
    // The inner screen stays hidden when the outer one is shown.
    const flex = { ...flexLayoutStatistics };
    await render(nested(false, true, true));
    expect(flexLayoutStatistics.measures - flex.measures).toBe(0);
    expect(visibleTree(f.scene)).toEqual(await snapshotOf(nested(false, true, true)));
    await render(nested(false, false, true));
    expect(visibleTree(f.scene)).toEqual(await snapshotOf(nested(false, false, true)));
    await render(nested(true, false, true));
    expect(visibleTree(f.scene)).toEqual(await snapshotOf(nested(true, false, true)));
    await render(nested(false, false));
    expect(visibleTree(f.scene)).toEqual(await snapshotOf(nested(false, false)));
  } finally {
    f.dispose();
  }
});

it("reports layout only while shown, and a revealed unchanged screen only if its rectangle differs", async () => {
  const f = mount();
  const reported: number[] = [];
  const onLayout = (event: unknown) =>
    reported.push(
      (event as { nativeEvent: { layout: { width: number } } }).nativeEvent.layout.width,
    );
  try {
    await f.render({ hidden: false, rows: 3, onLayout });
    expect(reported).toEqual([reported[0]]);
    const shown = reported.length;
    await f.render({ hidden: true, rows: 3, onLayout, title: true });
    await f.render({ hidden: false, rows: 3, onLayout });
    // Told nothing: the rectangle is the one it last published.
    expect(reported.length).toBe(shown);
    // Resized while hidden: told when it is shown.
    await f.render({ hidden: true, rows: 3, onLayout, title: true });
    await f.render({ hidden: true, rows: 3, onLayout, title: true, width: 1500 });
    expect(reported.length).toBe(shown);
    await f.render({ hidden: false, rows: 3, onLayout, width: 1500 });
    expect(reported.length).toBe(shown + 1);
  } finally {
    f.dispose();
  }
});

it("keeps later changes inside a revealed screen local to what changed", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 6 });
    await f.render({ hidden: true, rows: 6, title: true });
    await f.render({ hidden: false, rows: 6 });
    // A change inside the screen after it was revealed: planned from the retained walk,
    // with the screen's own Yoga nodes, not a layout of all of it again.
    const changed = await f.cost({ hidden: false, rows: 6, label: "Changed" });
    if (planned) expect(changed.sparse).toBe(1);
    if (planned) expect(changed.nodes).toBe(0);
    // The changed labels and what plans with them, not the 250 nodes of the screen.
    if (planned) expect(changed.visited).toBeLessThan(f.scene.nodes.size);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 6, label: "Changed" }));
  } finally {
    f.dispose();
  }
});

it("lays a kept screen out again when its area is resized while it stays shown", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 6 });
    // The screen's own elements did not change, but the room it is laid out in did.
    const resized = await f.cost({ hidden: false, rows: 6, width: 1500 });
    // Planned again without the kept plan, once; no endless attempts.
    if (planned) expect(resized.plans).toBeLessThanOrEqual(3);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 6, width: 1500 }));
    // And back: the kept plan of the wider screen is not applied to the narrower one.
    await f.render({ hidden: false, rows: 6, width: 1920 });
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 6, width: 1920 }));
    // A second resize is as local as the first commit after it.
    await f.render({ hidden: false, rows: 6, width: 1920, badge: true });
    expect(visibleTree(f.scene)).toEqual(
      await fresh({ hidden: false, rows: 6, width: 1920, badge: true }),
    );
  } finally {
    f.dispose();
  }
});

it("moves a kept screen's placements with it when it comes back somewhere else", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 4 });
    await f.render({ hidden: true, rows: 4, title: true });
    // The area moved while the screen was hidden: what was kept is shifted, not planned again.
    const back = await f.cost({ hidden: false, rows: 4, shift: 12 });
    if (planned) expect(back.mismatched).toBe(0);
    if (planned) expect(back.revived).toBeGreaterThanOrEqual(1);
    if (planned) expect(back.measures).toBe(0);
    if (planned) expect(back.acquired).toBe(0);
    // Its views are where a fresh render puts them on screen.
    const ids = ["h-card-0-0", "h-label-2-3", "h-card-3-5", "h-rows"];
    const moved = placementsOf(ids);
    expect(moved.every(Boolean)).toBe(true);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 4, shift: 12 }));
    const g = mount();
    try {
      await g.render({ hidden: false, rows: 4, shift: 12 });
      expect(moved).toEqual(placementsOf(ids));
    } finally {
      g.dispose();
    }
  } finally {
    f.dispose();
  }
});

it("plans a kept screen in full when what was kept is the wrong size on screen", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 4 });
    await f.render({ hidden: true, rows: 4, title: true });
    const back = await f.cost({ hidden: false, rows: 4, zoom: 0.5 });
    // Seen before it is tried: nothing of what was kept is applied.
    if (planned) expect(back.revived).toBe(0);
    if (planned) expect(back.plans).toBeLessThanOrEqual(3);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 4, zoom: 0.5 }));
    // Kept again from the new plan: the next reveal costs nothing.
    await f.render({ hidden: true, rows: 4, title: true, zoom: 0.5 });
    const again = await f.cost({ hidden: false, rows: 4, zoom: 0.5 });
    if (planned) expect(again.mismatched).toBe(0);
    if (planned) expect(again.revived).toBeGreaterThanOrEqual(1);
    if (planned) expect(again.measures).toBe(0);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 4, zoom: 0.5 }));
  } finally {
    f.dispose();
  }
});

it("keeps later changes inside a revealed screen local to what changed", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 6 });
    await f.render({ hidden: true, rows: 6, title: true });
    await f.render({ hidden: false, rows: 6 });
    // A change inside the screen after it was revealed: planned from the retained walk,
    // with the screen's own Yoga nodes, not a layout of all of it again.
    const changed = await f.cost({ hidden: false, rows: 6, label: "Changed" });
    if (planned) expect(changed.sparse).toBe(1);
    if (planned) expect(changed.nodes).toBe(0);
    // The changed labels and what plans with them, not the 250 nodes of the screen.
    if (planned) expect(changed.visited).toBeLessThan(f.scene.nodes.size);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 6, label: "Changed" }));
  } finally {
    f.dispose();
  }
});

it("lays a kept screen out again when its area is resized while it stays shown", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 6 });
    // The screen's own elements did not change, but the room it is laid out in did.
    const resized = await f.cost({ hidden: false, rows: 6, width: 1500 });
    // Planned again without the kept plan, once; no endless attempts.
    if (planned) expect(resized.plans).toBeLessThanOrEqual(3);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 6, width: 1500 }));
    // And back: the kept plan of the wider screen is not applied to the narrower one.
    await f.render({ hidden: false, rows: 6, width: 1920 });
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 6, width: 1920 }));
    // A second resize is as local as the first commit after it.
    await f.render({ hidden: false, rows: 6, width: 1920, badge: true });
    expect(visibleTree(f.scene)).toEqual(
      await fresh({ hidden: false, rows: 6, width: 1920, badge: true }),
    );
  } finally {
    f.dispose();
  }
});

it("reveals a kept screen while one card changes, planning that card and not the screen", async () => {
  const costs = [];
  for (const rows of sizes) {
    const f = mount();
    try {
      await f.render({ hidden: false, rows, focus: 1 });
      await f.render({ hidden: true, rows, focus: 1, title: true });
      // Back: the screen is uncovered and focus returns to another card in the same commit.
      const back = await f.cost({ hidden: false, rows, focus: 8 });
      costs.push(back);
      // The two cards that changed measure their two texts each; no other card does.
      if (planned) expect(back.measures).toBeLessThanOrEqual(4);
      // Every other card, however many, is applied as it was: each row that did not change
      // as a whole, and the parts of the two cards that rendered again but changed nothing.
      if (planned) expect(back.revived).toBeGreaterThanOrEqual(rows - 1);
      if (planned) expect(back.acquired).toBeLessThanOrEqual(2);
      expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows, focus: 8 }));
    } finally {
      f.dispose();
    }
  }
  // Seven more rows add each row and its six card roots to walk, not the cards' contents.
  if (planned)
    expect(costs[1].visited - costs[0].visited).toBeLessThanOrEqual(8 * (sizes[1] - sizes[0]));
  if (planned) expect(costs[1].nodes).toBe(costs[0].nodes);
});

it("plans the commits after a reveal that changed a card from the retained walk", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 4, focus: 1 });
    await f.render({ hidden: true, rows: 4, focus: 1, title: true });
    // Focus returns to another card as the screen is uncovered.
    const back = await f.cost({ hidden: false, rows: 4, focus: 8 });
    if (planned) expect(back.writes).toBeLessThanOrEqual(10);
    // Moving it on changes two cards: a sparse walk of those, with no layout of the screen
    // (its Yoga nodes are the ones kept while it was hidden) and no bitmap.
    for (const focus of [9, 10]) {
      const next = await f.cost({ hidden: false, rows: 4, focus });
      if (planned) expect(next.sparse).toBe(1);
      if (planned) expect(next.solves).toBe(0);
      if (planned) expect(next.nodes).toBe(0);
      if (planned) expect(next.visited).toBeLessThanOrEqual(20);
      if (planned) expect(next.acquired).toBe(0);
    }
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 4, focus: 10 }));
  } finally {
    f.dispose();
  }
});

it("moves the cards of a kept screen with a scroll, and plans none of them again", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 6 });
    // A structural change next to the rows, in the commit that scrolls them.
    const scrolled = await f.cost({ hidden: false, rows: 6, scroll: 240, badge: true });
    if (planned) expect(scrolled.mismatched).toBe(0);
    // The badge that came is planned among the rows that moved with the scroll, as a commit that
    // added something: the rows, which render again but are made of the same values, are not.
    if (planned) expect(scrolled.structuralEdits).toBe(1);
    if (planned) expect(scrolled.visited).toBeLessThanOrEqual(12);
    if (planned) expect(scrolled.measures).toBe(0);
    if (planned) expect(scrolled.acquired).toBe(0);
    const ids = ["h-card-0-0", "h-title-2-3", "h-card-5-5", "h-rows", "badge"];
    const placed = placementsOf(ids);
    expect(placed.every(Boolean)).toBe(true);
    expect(visibleTree(f.scene)).toEqual(
      await fresh({ hidden: false, rows: 6, scroll: 240, badge: true }),
    );
    const g = mount();
    try {
      await g.render({ hidden: false, rows: 6, scroll: 240, badge: true });
      expect(placed).toEqual(placementsOf(ids));
    } finally {
      g.dispose();
    }
  } finally {
    f.dispose();
  }
});

it("keeps a screen that changed in the commit that hid it, from the next commit on", async () => {
  const costs = [];
  for (const rows of sizes) {
    const f = mount();
    try {
      await f.render({ hidden: false, rows, focus: 1 });
      // A card changes (its focus ring) in the commit that covers the screen.
      await f.render({ hidden: true, rows, focus: 8, title: true });
      // What changes elsewhere while it is covered does not plan it again.
      const added = await f.cost({ hidden: true, rows, focus: 8, title: true, badge: true });
      expect(visibleTree(f.scene)).toEqual(
        await fresh({ hidden: true, rows, focus: 8, title: true, badge: true }),
      );
      const removed = await f.cost({ hidden: true, rows, focus: 8, title: true });
      expect(visibleTree(f.scene)).toEqual(
        await fresh({ hidden: true, rows, focus: 8, title: true }),
      );
      costs.push({ added, removed });
      for (const cost of [added, removed]) {
        if (planned) expect(cost.visited, `${rows} rows`).toBeLessThanOrEqual(12);
        if (planned) expect(cost.measures).toBe(0);
        if (planned) expect(cost.acquired).toBe(0);
      }
      // Shown again, it is what a fresh render gives.
      await f.render({ hidden: false, rows, focus: 8 });
      expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows, focus: 8 }));
    } finally {
      f.dispose();
    }
  }
  // What it costs does not grow with the screen.
  if (planned) expect(costs[1].added.visited).toBe(costs[0].added.visited);
  if (planned) expect(costs[1].removed.visited).toBe(costs[0].removed.visited);
});

it("shows what a hidden plan was made for as a fresh render does, whatever changed meanwhile", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 4, focus: 1 });
    await f.render({ hidden: true, rows: 4, focus: 8, title: true });
    await f.render({ hidden: true, rows: 4, focus: 8, title: true, badge: true });
    // The text, the structure and the size of the area change while it is covered.
    await f.render({ hidden: true, rows: 4, focus: 8, title: true, badge: true, label: "Later" });
    await f.render({ hidden: true, rows: 5, focus: 8, title: true, badge: true, label: "Later" });
    await f.render({ hidden: false, rows: 5, focus: 9, badge: true, label: "Later" });
    expect(visibleTree(f.scene)).toEqual(
      await fresh({ hidden: false, rows: 5, focus: 9, badge: true, label: "Later" }),
    );
    // Hidden once more without any change, and shown at no cost.
    await f.render({ hidden: true, rows: 5, focus: 9, badge: true, label: "Later", title: true });
    const back = await f.cost({ hidden: false, rows: 5, focus: 9, badge: true, label: "Later" });
    expect(back.measures).toBe(0);
    expect(visibleTree(f.scene)).toEqual(
      await fresh({ hidden: false, rows: 5, focus: 9, badge: true, label: "Later" }),
    );
  } finally {
    f.dispose();
  }
});

it("covers a screen with a page that comes and uncovers it as the page goes, planning neither screen in full", async () => {
  const costs = [];
  for (const rows of sizes) {
    const f = mount();
    try {
      await f.render({ hidden: false, rows });
      const nodes = f.scene.nodes.size;
      // The page comes and the screen is hidden in one commit.
      const covered = await f.cost({ hidden: true, rows, title: true });
      expect(covered.structuralEdits).toBe(1);
      expect(covered.mismatched).toBe(0);
      expect(covered.measures).toBeLessThanOrEqual(rows * 6 * 3);
      expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: true, rows, title: true }));
      // The page goes and the screen is shown again, unchanged.
      const back = await f.cost({ hidden: false, rows });
      expect(back.structuralEdits).toBe(1);
      expect(back.revived).toBeGreaterThanOrEqual(1);
      expect(back.measures).toBe(0);
      expect(back.nodes).toBe(0);
      expect(back.acquired).toBe(0);
      expect(back.visited).toBeLessThan(nodes / 4);
      expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows }));
      costs.push(back);
    } finally {
      f.dispose();
    }
  }
  // Showing it costs the same whatever the size of the screen.
  expect(costs[1].visited).toBe(costs[0].visited);
});

/** What a screen's placements and fields look like to the app, for comparing with a fresh render. */
const revealedIds = [
  "home",
  "h-rows",
  "h-row-0",
  "h-card-0-1",
  "h-card-1-2",
  "h-card-1-3",
  "h-title-1-3",
  "h-label-2-0",
  "h-card-2-5",
];

it("shows a screen that changed in the commit that shows it by planning what changed, not the screen", async () => {
  const costs = [];
  for (const rows of sizes) {
    const f = mount();
    try {
      await f.render({ hidden: false, rows, focus: 1 });
      await f.render({ hidden: true, rows, focus: 1, title: true });
      // Back: the page goes, the screen is shown, and focus lands on another card in the same commit.
      const back = await f.cost({ hidden: false, rows, focus: 8 });
      costs.push(back);
      if (planned) expect(back.structuralEdits, `${rows} rows`).toBe(1);
      if (planned) expect(back.sparse).toBe(1);
      if (planned) expect(back.mismatched).toBe(0);
      if (planned) expect(back.nodes).toBe(0);
      if (planned) expect(back.measures).toBeLessThanOrEqual(4);
      if (planned) expect(back.acquired).toBeLessThanOrEqual(2);
      if (planned) expect(back.writes).toBeLessThanOrEqual(12);
      const placed = placementsOf(revealedIds);
      expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows, focus: 8 }));
      const g = mount();
      try {
        await g.render({ hidden: false, rows, focus: 8 });
        expect(placed).toEqual(placementsOf(revealedIds));
      } finally {
        g.dispose();
      }
    } finally {
      f.dispose();
    }
  }
  // Seven more rows add one visit each (the root of a row that is shown again), nothing inside.
  if (planned)
    expect(costs[1].visited - costs[0].visited).toBeLessThanOrEqual(2 * (sizes[1] - sizes[0]));
});

it("shows a screen that changed while it was hidden by planning what changed, not the screen", async () => {
  const costs = [];
  for (const rows of sizes) {
    const f = mount();
    try {
      await f.render({ hidden: false, rows, focus: 1 });
      await f.render({ hidden: true, rows, focus: 1, title: true });
      // Something in the covered screen changes while it is covered.
      const coverPaint = visibleTree(f.scene);
      await f.render({ hidden: true, rows, focus: 8, title: true });
      expect(visibleTree(f.scene)).toEqual(coverPaint);
      const back = await f.cost({ hidden: false, rows, focus: 9 });
      costs.push(back);
      // Planned from what changed in it since it was shown: one card then, two cards now.
      if (planned) expect(back.structuralEdits, `${rows} rows`).toBe(1);
      if (planned) expect(back.sparse).toBe(1);
      if (planned) expect(back.mismatched).toBe(0);
      if (planned) expect(back.nodes).toBe(0);
      if (planned) expect(back.measures).toBe(0);
      if (planned) expect(back.acquired).toBeLessThanOrEqual(3);
      if (planned) expect(back.visited).toBeLessThan(f.scene.nodes.size / 4);
      const placed = placementsOf(revealedIds);
      expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows, focus: 9 }));
      const g = mount();
      try {
        await g.render({ hidden: false, rows, focus: 9 });
        expect(placed).toEqual(placementsOf(revealedIds));
      } finally {
        g.dispose();
      }
    } finally {
      f.dispose();
    }
  }
  if (planned)
    expect(costs[1].visited - costs[0].visited).toBeLessThanOrEqual(2 * (sizes[1] - sizes[0]));
});

it("plans the commits after such a reveal from what changed in them", async () => {
  const f = mount();
  try {
    await f.render({ hidden: false, rows: 4, focus: 1 });
    await f.render({ hidden: true, rows: 4, focus: 1, title: true });
    await f.render({ hidden: true, rows: 4, focus: 8, title: true });
    await f.render({ hidden: false, rows: 4, focus: 9 });
    for (const focus of [10, 11]) {
      const next = await f.cost({ hidden: false, rows: 4, focus });
      if (planned) expect(next.sparse).toBe(1);
      if (planned) expect(next.solves).toBe(0);
      if (planned) expect(next.visited).toBeLessThanOrEqual(30);
      if (planned) expect(next.acquired).toBe(0);
    }
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 4, focus: 11 }));
    // Covered again, and shown unchanged: no work.
    await f.render({ hidden: true, rows: 4, focus: 11, title: true });
    const again = await f.cost({ hidden: false, rows: 4, focus: 11 });
    if (planned) expect(again.measures).toBe(0);
    if (planned) expect(again.visited).toBeLessThanOrEqual(8);
    expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows: 4, focus: 11 }));
  } finally {
    f.dispose();
  }
});

it("covers a screen that changed in the commit that covers it by planning what changed", async () => {
  const costs = [];
  for (const rows of sizes) {
    const f = mount();
    try {
      await f.render({ hidden: false, rows, focus: 1 });
      // A card of the screen changes (its focus ring) as the page that covers it comes.
      const covered = await f.cost({ hidden: true, rows, focus: 8, title: true });
      costs.push(covered);
      if (planned) expect(covered.structuralEdits, `${rows} rows`).toBe(1);
      if (planned) expect(covered.mismatched).toBe(0);
      expect(visibleTree(f.scene)).toEqual(
        await fresh({ hidden: true, rows, focus: 8, title: true }),
      );
      await f.render({ hidden: false, rows, focus: 8 });
      expect(visibleTree(f.scene)).toEqual(await fresh({ hidden: false, rows, focus: 8 }));
    } finally {
      f.dispose();
    }
  }
});

/** A small deterministic generator, so a failing seed can be replayed. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

it.each(Array.from({ length: Number(process.env.RNR_FUZZ_SEEDS ?? 12) }, (_, index) => index + 1))(
  "equals a fresh render when a screen is hidden and shown among pages, rows and text that change (seed %i)",
  async (seed) => {
    const next = seeded(seed);
    const f = mount();
    try {
      let props: AppProps = { hidden: false, rows: 3 };
      await f.render(props);
      for (let step = 0; step < 14; step++) {
        const names: string[] = [];
        for (let edit = next() < 0.3 ? 2 : 1; edit > 0; edit--) {
          const pick = Math.floor(next() * 9);
          if (pick === 0 || pick === 1) {
            props = { ...props, hidden: !props.hidden };
            names.push("hidden");
          } else if (pick === 2) {
            props = { ...props, title: !props.title };
            names.push("title page");
          } else if (pick === 3) {
            props = { ...props, badge: !props.badge };
            names.push("badge");
          } else if (pick === 4) {
            props = { ...props, rows: 3 + Math.floor(next() * 3) };
            names.push("rows");
          } else if (pick === 5) {
            props = {
              ...props,
              label: ["Label", "Other", "A longer label"][Math.floor(next() * 3)],
            };
            names.push("label");
          } else if (pick === 6) {
            props = { ...props, focus: Math.floor(next() * 15) };
            names.push("focus");
          } else if (pick === 7) {
            props = { ...props, scroll: [0, 120, 240][Math.floor(next() * 3)] };
            names.push("scroll");
          } else {
            props = { ...props, width: [1920, 1500][Math.floor(next() * 2)] };
            names.push("width");
          }
        }
        await f.render(props);
        // What the app can ask of a screen that is shown is what a fresh render gives.
        const ids = props.hidden ? [] : props.title ? [...revealedIds, "titlepage"] : revealedIds;
        const placed = placementsOf(ids);
        const label = `seed ${seed} step ${step}: ${names.join(", ")}`;
        expect(visibleTree(f.scene), label).toEqual(await fresh(props));
        if (ids.length) expect(placed, label).toEqual(await freshPlacements(props, ids));
      }
    } finally {
      f.dispose();
    }
  },
  60_000,
);
