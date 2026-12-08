import { createElement as h, type ReactNode } from "react";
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

/**
 * An application that memoizes nothing: every component renders again whenever
 * its parent does, and builds new style objects and inline callbacks as it goes.
 * Rendering again with the same values must cost nothing.
 */

const textProvider = (scene: RecordingSceneGraph) => ({
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  fontAsset: () => "fixture:/regular.ttf",
  preparedFieldFont: () => scene.root,
  readRetainedFontLineHeight: () => 20,
});

interface AppProps {
  /** Changes on every render and is shown nowhere: a parent's own state. */
  readonly tick: number;
  readonly hidden?: boolean;
  readonly title?: boolean;
  readonly rows?: number;
  readonly label?: string;
  /** The index of the focused card. */
  readonly focus?: number;
  readonly badge?: string;
  readonly onFocus?: (id: string) => void;
  readonly onLayout?: (event: unknown) => void;
}

let host: NativeHostContextValue | undefined;
const Probe = () => {
  host = useNativeHost();
  return null;
};

// Nothing here is memoized, and every render builds its styles and callbacks again.
function Card({
  app,
  prefix,
  row,
  column,
}: {
  app: AppProps;
  prefix: string;
  row: number;
  column: number;
}) {
  const id = `${prefix}-card-${row}-${column}`;
  const focused = app.focus === row * 6 + column;
  return h(
    Pressable,
    {
      nativeID: id,
      onFocus: () => app.onFocus?.(id),
      onPress: () => app.onFocus?.(`press-${id}`),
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
      { numberOfLines: 1, style: { width: 168, fontSize: 18, letterSpacing: 1 } },
      `Title ${row} ${column}`,
    ),
    h(Text, { style: { width: 168 } }, `${app.label ?? "Label"} ${row}`),
    h(
      View,
      { style: { flexDirection: "row", height: 12 } },
      ...Array.from({ length: 16 }, (_, index) =>
        h(View, { key: index, style: { width: 12, height: 12, marginRight: 2 } }),
      ),
    ),
  );
}

function Rows({ app, prefix }: { app: AppProps; prefix: string }) {
  const out: ReactNode[] = [];
  for (let r = 0; r < (app.rows ?? 4); r++) {
    const cards: ReactNode[] = [];
    for (let c = 0; c < 6; c++) cards.push(h(Card, { key: c, app, prefix, row: r, column: c }));
    out.push(
      h(
        View,
        {
          key: r,
          nativeID: `${prefix}-row-${r}`,
          style: { flexDirection: "row", height: 220, marginBottom: 8 },
          ...(r === 0 && prefix === "h" ? { onLayout: app.onLayout } : {}),
        },
        ...cards,
      ),
    );
  }
  return h(ScrollViewLayer, { nativeID: `${prefix}-rows`, style: { flex: 1 } }, ...out);
}

const fill = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 } as const;
const app = (props: AppProps) =>
  h(
    View,
    { nativeID: "area", style: { width: 1920, height: 1080 } },
    h(Probe),
    h(
      View,
      { nativeID: "home", style: { ...fill, ...(props.hidden ? { display: "none" } : {}) } },
      h(Rows, { app: props, prefix: "h" }),
    ),
    props.badge === undefined
      ? null
      : h(Text, { nativeID: "badge", style: { width: 100, height: 20 } }, props.badge),
    props.title
      ? h(View, { nativeID: "titlepage", style: fill }, h(Rows, { app: props, prefix: "t" }))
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
      writes: scene.operations.slice(writes).filter((op) => op.operation === "set").length,
      acquired: rasters.acquired - acquired,
    };
  };
  const dispose = () => {
    root.unmount();
    input.dispose();
  };
  return { scene, rasters, root, render, cost, dispose };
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
  return prune(normalizedSnapshot(scene) as never);
}

async function fresh(props: AppProps) {
  const f = mount();
  try {
    await f.render(props);
    return visibleTree(f.scene);
  } finally {
    f.dispose();
  }
}

it("costs nothing to render again with the same values, whatever the application memoizes", async () => {
  const f = mount();
  try {
    await f.render({ tick: 0, rows: 6 });
    expect(f.scene.nodes.size).toBeGreaterThan(240);
    for (const tick of [1, 2]) {
      const again = await f.cost({ tick, rows: 6, onFocus: () => undefined });
      expect(again.plans).toBe(0);
      expect(again.solves).toBe(0);
      expect(again.styleWrites).toBe(0);
      expect(again.measures).toBe(0);
      expect(again.visited).toBe(0);
      expect(again.writes).toBe(0);
      expect(again.acquired).toBe(0);
    }
    expect(visibleTree(f.scene)).toEqual(await fresh({ tick: 0, rows: 6 }));
  } finally {
    f.dispose();
  }
});

it("plans only what changed when everything else renders again", async () => {
  const f = mount();
  try {
    await f.render({ tick: 0, rows: 6, focus: 1, badge: "a" });
    const small = await f.cost({ tick: 1, rows: 6, focus: 1, badge: "b" });
    // One label.
    if (planned) expect(small.sparse).toBe(1);
    if (planned) expect(small.solves).toBeLessThanOrEqual(1);
    if (planned) expect(small.visited).toBeLessThanOrEqual(6);
    const moved = await f.cost({ tick: 2, rows: 6, focus: 8, badge: "b" });
    // Two cards changed their border and scale: not the other 34 cards.
    if (planned) expect(moved.sparse).toBe(1);
    if (planned) expect(moved.nodes).toBe(0);
    if (planned) expect(moved.visited).toBeLessThanOrEqual(60);
    expect(visibleTree(f.scene)).toEqual(await fresh({ tick: 2, rows: 6, focus: 8, badge: "b" }));
  } finally {
    f.dispose();
  }
});

it("keeps a covered screen while it renders again in the commit that covers it, and reveals it again", async () => {
  const f = mount();
  try {
    await f.render({ tick: 0, rows: 6 });
    // The pressed card renders again in the same commit that covers its screen.
    await f.render({ tick: 1, rows: 6, hidden: true, title: true });
    const again = await f.cost({ tick: 2, rows: 6, hidden: true, title: true });
    expect(again.plans).toBe(0);
    expect(again.writes).toBe(0);
    const back = await f.cost({ tick: 3, rows: 6 });
    // Applied as it was: neither measured, planned nor drawn.
    expect(back.revived).toBeGreaterThanOrEqual(1);
    expect(back.measures).toBe(0);
    expect(back.nodes).toBe(0);
    expect(back.acquired).toBe(0);
    expect(back.visited).toBeLessThanOrEqual(6);
    expect(visibleTree(f.scene)).toEqual(await fresh({ tick: 3, rows: 6 }));
  } finally {
    f.dispose();
  }
});

it("calls the handlers of the latest render, though rendering again was no change", async () => {
  const f = mount();
  try {
    const calls: string[] = [];
    const laid: string[] = [];
    await f.render({
      tick: 0,
      onFocus: (id) => calls.push(`old ${id}`),
      onLayout: () => laid.push("old"),
    });
    expect(laid).toEqual(["old"]);
    await f.render({
      tick: 1,
      onFocus: (id) => calls.push(`new ${id}`),
      onLayout: () => laid.push("new"),
    });
    host!.dispatchFocus("h-card-0-1", true);
    expect(calls).toEqual(["new h-card-0-1"]);
    // A layout change reports to the latest callback.
    await f.render({
      tick: 2,
      badge: "wider",
      onFocus: (id) => calls.push(`newer ${id}`),
      onLayout: () => laid.push("newer"),
    });
    host!.dispatchFocus("h-card-0-2", true);
    expect(calls).toEqual(["new h-card-0-1", "newer h-card-0-2"]);
    expect(laid).toEqual(["old"]);
  } finally {
    f.dispose();
  }
});
