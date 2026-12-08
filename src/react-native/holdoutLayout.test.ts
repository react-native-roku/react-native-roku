// The 48-row route catalog from benchmarks/navigation/holdout, with its geometry.
import { createElement as h, useRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { flexLayoutScope, flexLayoutStatistics } from "../layout/flexLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Image } from "./image";
import { Pressable, Text } from "./primitives";
import { FlatList, type FlatListHandle } from "./flatList";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

const rowHeight = 96,
  windowHeight = 3 * rowHeight,
  wide = 720;
const routes = Array.from({ length: 48 }, (_, i) => ({
  id: "route-" + (i + 1),
  title:
    i % 3 === 1
      ? "Route " + (i + 1) + " — Long ridge walk past the lakes and back to the valley"
      : "Route " + (i + 1) + " — Valley walk",
}));
const reveal = (index: number, offset: number) => {
  const top = index * rowHeight;
  return Math.max(0, Math.min(top, Math.max(offset, top + rowHeight - windowHeight)));
};
function Holdout() {
  const [active, setActive] = useState(routes[0].id);
  void active;
  const list = useRef<FlatListHandle>(null);
  const offset = useRef(0);
  return h(FlatList<(typeof routes)[number]>, {
    ref: list,
    nativeID: "holdout-window",
    data: routes,
    style: { width: wide, height: windowHeight, flexGrow: 0 },
    initialScrollIndex: 0,
    initialNumToRender: 5,
    windowSize: 3,
    keyExtractor: (item) => item.id,
    getItemLayout: (_: unknown, i: number) => ({
      index: i,
      length: rowHeight,
      offset: i * rowHeight,
    }),
    onLayout: () => list.current?.scrollToOffset({ offset: offset.current, animated: false }),
    renderItem: ({ item, index: i }) =>
      h(
        Pressable,
        {
          nativeID: item.id,
          style: ({ focused }: { focused: boolean }) => ({
            width: wide,
            height: rowHeight,
            flexDirection: "row",
            backgroundColor: focused ? "#3456c0" : "#303040",
          }),
          onFocus: () => {
            setActive(item.id);
            const next = reveal(i, offset.current);
            if (next !== offset.current) {
              offset.current = next;
              list.current?.scrollToOffset({ offset: next, animated: false });
            }
          },
        },
        h(Image, {
          source: { uri: "https://example.invalid/c.png" },
          style: { width: 96, height: rowHeight },
        }),
        h(Text, { style: { width: 600, fontSize: 26 } }, item.title),
      ),
  });
}
// Timers are fake so that the list's batching and quiet-period timers (50 and
// 400 ms) cannot fire part way through a measured move on a slow machine.
// Each settle only runs work that is already due.
afterEach(() => vi.useRealTimers());
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
    await vi.advanceTimersByTimeAsync(0);
  }
};

it("reads back about half the tree when the route catalog scrolls", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 1280, height: 720 },
    input,
    text: {
      prepare() {},
      metrics: (style) => ({
        lineHeight: 30,
        width: (value: string) => value.length * Number(style.fontSize ?? 20) * 0.52,
      }),
    },
    onError(error) {
      throw error;
    },
  });
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  try {
    root.render(h(Holdout));
    await settle(root);
    scene.emit(node("route-1"), "focusedChild", "route-1");
    await settle(root);
    for (let to = 2; to <= 20; to++) {
      const statistics = { ...flexLayoutStatistics };
      const scope = { ...flexLayoutScope };
      scene.emit(node(`route-${to}`), "focusedChild", `route-${to}`);
      await settle(root);
      const solves = flexLayoutStatistics.solves - statistics.solves;
      const reads = flexLayoutScope.scopeRecords - scope.scopeRecords;
      if (to <= 4) {
        // Moves inside the visible rows only repaint.
        if (planned) expect([solves, reads]).toEqual([0, 0]);
        continue;
      }
      // A scrolling move changes the spacers and the rows around the window.
      // The fixed-size list view holds all of it, so Yoga calculates from
      // there, and the rows that did not change are read back but not walked
      // (the whole tree has up to 38 records).
      if (planned) expect(solves).toBe(1);
      if (planned) expect(flexLayoutScope.boundarySolves - scope.boundarySolves).toBe(1);
      if (planned) expect(reads).toBeLessThanOrEqual(24);
    }
    const incremental = scene.snapshot();
    root.refreshNative();
    await settle(root);
    expect(scene.snapshot()).toEqual(incremental);
  } finally {
    root.unmount();
    input.dispose();
  }
}, 30_000);
