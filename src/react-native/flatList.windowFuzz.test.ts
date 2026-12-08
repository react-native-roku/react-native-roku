import { createElement, createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle } from "./flatList";
import { Text, View } from "./primitives";

type Row = { id: string };
const rowHeight = 96;
const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) };
// Seeded random scrolls: visible rows stay mounted and the window completes.
afterEach(() => vi.useRealTimers());
async function settle(root: ReturnType<typeof createNativeRoot>) {
  for (let i = 0; i < 5; i++) {
    await root.whenCommitted();
    root.flush();
  }
}
function rng(seed: number) {
  return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
for (const seed of Array.from({ length: 100 }, (_, i) => i + 10)) {
  it(`keeps visible rows mounted and completes the window when quiet (seed ${seed})`, async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { viewport: { width: 1280, height: 720 }, text });
    const list = createRef<FlatListHandle>();
    const data: Row[] = Array.from({ length: 48 }, (_, i) => ({ id: `row-${i}` }));
    root.render(
      createElement(FlatList<Row>, {
        ref: list,
        data,
        keyExtractor: (item) => item.id,
        getItemLayout: (_d, index) => ({ index, length: rowHeight, offset: index * rowHeight }),
        initialNumToRender: 5,
        windowSize: 3,
        showsVerticalScrollIndicator: false,
        style: { width: 720, height: 3 * rowHeight, flexGrow: 0 },
        renderItem: ({ item }) =>
          createElement(
            View,
            { nativeID: item.id, style: { width: 720, height: rowHeight } },
            createElement(Text, { style: { width: 600 } }, item.id),
          ),
      }),
    );
    const mounted = () =>
      new Set(
        [...scene.nodes.values()]
          .map((n) => n.fields.id)
          .filter((id): id is string => typeof id === "string" && id.startsWith("row-"))
          .map((id) => Number(id.slice(4))),
      );
    const r = rng(seed);
    try {
      await settle(root);
      await vi.advanceTimersByTimeAsync(1000);
      await settle(root);
      let row = 0;
      for (let step = 0; step < 60; step++) {
        const kind = r();
        row = Math.max(
          0,
          Math.min(
            45,
            kind < 0.6
              ? row + (r() < 0.5 ? 1 : -1)
              : kind < 0.8
                ? row + Math.floor(r() * 10 - 5)
                : Math.floor(r() * 45),
          ),
        );
        list.current!.scrollToOffset({ offset: row * rowHeight, animated: false });
        await settle(root);
        const m = mounted();
        for (let i = row; i < Math.min(48, row + 3); i++)
          expect(
            m.has(i),
            `seed ${seed} step ${step} row ${i} visible must be mounted; mounted=${[...m].sort((a, b) => a - b)}`,
          ).toBe(true);
        await vi.advanceTimersByTimeAsync(Math.floor(r() * 300));
        await settle(root);
      }
      await vi.advanceTimersByTimeAsync(5000);
      await settle(root);
      const m = [...mounted()].sort((a, b) => a - b);
      const expected = Array.from({ length: 48 }, (_, i) => i).filter(
        (i) => i >= Math.max(0, row - 4) && i <= Math.min(47, row + 6),
      );
      expect(m, `seed ${seed} final row ${row}`).toEqual(expected);
    } finally {
      root.unmount();
    }
  });
}
