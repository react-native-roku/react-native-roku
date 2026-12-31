import { createElement, createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle } from "./flatList";
import { Image } from "./image";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";

type Row = { id: string };
const rowHeight = 96;
const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) };

/** Counts each host apply, and how many of them add or remove native nodes.
 * Adding or removing a row changes the tree shape, which is the expensive kind. */
class CountingScene extends RecordingSceneGraph {
  applies = 0;
  structural = 0;
  private structuralNow = false;
  override create(type: string) {
    this.structuralNow = true;
    return super.create(type);
  }
  override remove(...args: Parameters<RecordingSceneGraph["remove"]>) {
    this.structuralNow = true;
    super.remove(...args);
  }
  override batch(work: () => void) {
    this.structuralNow = false;
    super.batch(work);
    this.applies++;
    if (this.structuralNow) this.structural++;
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function settle(root: ReturnType<typeof createNativeRoot>) {
  for (let index = 0; index < 5; index++) {
    await root.whenCommitted();
    root.flush();
  }
}

function catalog() {
  const scene = new CountingScene();
  const root = createNativeRoot(scene, { viewport: { width: 1280, height: 720 }, text });
  const list = createRef<FlatListHandle>();
  const data: Row[] = Array.from({ length: 48 }, (_, index) => ({ id: `row-${index}` }));
  let renderItemCalls = 0;
  root.render(
    createElement(FlatList<Row>, {
      ref: list,
      data,
      keyExtractor: (item) => item.id,
      getItemLayout: (_data, index) => ({ index, length: rowHeight, offset: index * rowHeight }),
      initialNumToRender: 5,
      windowSize: 3,
      showsVerticalScrollIndicator: false,
      style: { width: 720, height: 3 * rowHeight, flexGrow: 0 },
      renderItem: ({ item }) => {
        renderItemCalls++;
        return createElement(
          View,
          { nativeID: item.id, style: { width: 720, height: rowHeight, flexDirection: "row" } },
          createElement(Image, {
            source: "pkg:///images/cover.png",
            style: { width: 96, height: rowHeight },
          }),
          createElement(Text, { style: { width: 600, fontSize: 26 } }, item.id),
        );
      },
    }),
  );
  const mounted = () =>
    [...scene.nodes.values()]
      .map((node) => node.fields.id)
      .filter((id): id is string => typeof id === "string" && id.startsWith("row-"))
      .map((id) => Number(id.slice(4)))
      .sort((a, b) => a - b);
  return { scene, root, list, mounted, renderItemCalls: () => renderItemCalls };
}

describe("FlatList scroll commits", () => {
  it("reconciles the list window with a focus scroll before delivering onScroll", async () => {
    vi.stubGlobal("__RNR_PERF_TRACE__", true);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const scene = new RecordingSceneGraph();
    const input = new NativeInput();
    const root = createNativeRoot(scene, {
      input,
      viewport: { width: 300, height: 200 },
      text,
    });
    const offsets: Array<{ event: number; native: unknown }> = [];
    const focused: string[] = [];
    const data = [{ id: "first" }, { id: "second" }, { id: "third" }];
    try {
      root.render(
        createElement(FlatList<Row>, {
          data,
          horizontal: true,
          nativeID: "rail",
          style: { width: 160, height: 90, flexGrow: 0 },
          showsHorizontalScrollIndicator: false,
          getItemLayout: (_items, index) => ({ index, offset: index * 100, length: 100 }),
          tvFocusScrollPlan: ({ start }) => start,
          onScroll: ({ nativeEvent }) => {
            const rail = [...scene.nodes.values()].find((node) => node.fields.id === "rail");
            offsets.push({
              event: nativeEvent.contentOffset.x,
              native: rail?.children[0]?.fields.translation,
            });
          },
          renderItem: ({ item }) =>
            createElement(Pressable, {
              nativeID: item.id,
              style: { width: 100, height: 80 },
              onFocus: () => focused.push(item.id),
            }),
        }),
      );
      await settle(root);
      offsets.length = 0;
      for (const [id, offset] of [
        ["third", 140],
        ["second", 100],
        ["first", 0],
      ] as const) {
        log.mockClear();
        input.observeFocus(id, true);
        await settle(root);
        expect(input.navigationFocusID).toBe(id);
        expect(offsets.at(-1)).toEqual({ event: offset, native: [-offset || 0, 0] });
        expect(
          log.mock.calls.filter(([line]) => String(line).startsWith("RNR_T react-commit-start ")),
        ).toHaveLength(1);
      }
      expect(focused).toEqual(["third", "second", "first"]);
      expect(offsets).toHaveLength(3);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("commits a jump to a new visible window without a second render to remember it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("__RNR_PERF_TRACE__", true);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const f = catalog();
    try {
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(1000);
      await settle(f.root);
      log.mockClear();
      f.list.current!.scrollToOffset({ offset: 24 * rowHeight, animated: false });
      await settle(f.root);
      expect(f.mounted()).toEqual(expect.arrayContaining([24, 25, 26]));
      expect(
        log.mock.calls.filter(([line]) => String(line).startsWith("RNR_T react-commit-start ")),
      ).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1000);
      await settle(f.root);
      expect(f.mounted()).toEqual(expect.arrayContaining([23, 24, 25, 26, 27]));
    } finally {
      f.root.unmount();
    }
  });

  // The image catalog scrolls one row per key press, about 240 ms apart. Before
  // overscan could lag, every such scroll was followed by a background commit
  // that added one row ahead and retired one behind (seven structural applies
  // and 14 applies in all for these seven scrolls). Now the window may lag by
  // half its overscan, so the scrolls in between only move the existing rows.
  it("shares one overscan commit between several one-row scrolls", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = catalog();
    try {
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(1000);
      await settle(f.root);
      const steadyRows = f.mounted();
      f.scene.applies = 0;
      f.scene.structural = 0;
      for (let step = 1; step <= 7; step++) {
        f.list.current!.scrollToOffset({ offset: step * rowHeight, animated: false });
        await settle(f.root);
        // The visible rows and their neighbours are always there for focus.
        const rows = f.mounted();
        for (let index = Math.max(0, step - 1); index <= step + 3; index++)
          expect(rows).toContain(index);
        await vi.advanceTimersByTimeAsync(240);
        await settle(f.root);
      }
      expect(steadyRows).toEqual([0, 1, 2, 3, 4, 5, 6]);
      expect(f.scene.structural).toBe(2);
      // One apply per scroll, plus the two shared overscan commits.
      expect(f.scene.applies).toBe(9);
      // Still short of the full overscan, which would be rows 3-13.
      expect(f.mounted()).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    } finally {
      f.root.unmount();
    }
    expect(f.scene.nodes.size).toBe(1);
  });

  it("fills the settled window exactly once the list has been quiet", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = catalog();
    try {
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(1000);
      await settle(f.root);
      for (let step = 1; step <= 7; step++) {
        f.list.current!.scrollToOffset({ offset: step * rowHeight, animated: false });
        await settle(f.root);
        await vi.advanceTimersByTimeAsync(240);
        await settle(f.root);
      }
      const rapid = f.scene.structural;
      // Just short of the quiet period nothing has been added or retired.
      await vi.advanceTimersByTimeAsync(100);
      await settle(f.root);
      expect(f.scene.structural).toBe(rapid);
      await vi.advanceTimersByTimeAsync(300);
      await settle(f.root);
      // Visible rows 7-9 with three rows of overscan either side, exactly what
      // a list that had never lagged settles on (one catch-up commit).
      expect(f.mounted()).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      expect(f.scene.structural).toBe(rapid + 1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      f.root.unmount();
    }
    expect(f.scene.nodes.size).toBe(1);
  });

  it("defers the catch-up when another scroll arrives during the quiet period", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = catalog();
    try {
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(1000);
      await settle(f.root);
      f.list.current!.scrollToOffset({ offset: rowHeight, animated: false });
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(300);
      await settle(f.root);
      const before = f.scene.structural;
      f.list.current!.scrollToOffset({ offset: 2 * rowHeight, animated: false });
      await settle(f.root);
      // 300 ms after the second scroll is 600 ms after the first.
      await vi.advanceTimersByTimeAsync(300);
      await settle(f.root);
      expect(f.scene.structural).toBe(before);
      expect(f.mounted()).toEqual([0, 1, 2, 3, 4, 5, 6]);
      await vi.advanceTimersByTimeAsync(200);
      await settle(f.root);
      // Visible rows 2-4 with three rows of overscan either side.
      expect(f.mounted()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    } finally {
      f.root.unmount();
    }
  });

  it("still brings the window all the way to its target once it falls too far behind", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = catalog();
    try {
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(1000);
      await settle(f.root);
      f.list.current!.scrollToOffset({ offset: 20 * rowHeight, animated: false });
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(1000);
      await settle(f.root);
      // Visible rows 20-22 with the usual overscan on each side.
      expect(f.mounted()).toEqual([16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26]);
    } finally {
      f.root.unmount();
    }
  });
});
