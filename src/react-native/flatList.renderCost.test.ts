import { createElement, createRef, useLayoutEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle, type FlatListProps } from "./flatList";
import { View } from "./primitives";

type Item = { id: string };
const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) };

async function settle(root: ReturnType<typeof createNativeRoot>) {
  for (let index = 0; index < 6; index++) {
    await root.whenCommitted();
    root.flush();
  }
}

function fixture(height = 200) {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    strictMode: true,
    viewport: { width: 400, height },
    text,
  });
  const ids = () =>
    [...scene.nodes.values()]
      .map((node) => node.fields.id)
      .filter((id): id is string => typeof id === "string" && id.startsWith("row-"))
      .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
  const dispose = async () => {
    root.unmount();
    await root.whenCommitted();
    expect([scene.nodes.size, scene.listenerCount]).toEqual([1, 0]);
  };
  return { scene, root, ids, dispose };
}

afterEach(() => vi.useRealTimers());

describe("FlatList render cost", () => {
  // Mirrors examples/minimal/src/collectionViewability.ts, which allows fewer
  // than 200 renderItem calls per case. Before cell memoization these cases
  // took 84, 252 and more than 200 calls; before d4f751b they took 48, 144
  // and 144. The budgets below are the current counts.
  it.each([
    [false, 1, true, 38],
    [false, 3, true, 114],
    [true, 1, false, 38],
  ] as const)(
    "keeps renderItem work windowed in a 30,001 item list (horizontal=%s columns=%s declared=%s)",
    async (horizontal, columns, declared, budget) => {
      const f = fixture(),
        ref = createRef<FlatListHandle>();
      let data = Array.from({ length: 30001 }, (_, index) => ({ id: String(index) })),
        renders = 0;
      const render = async () => {
        f.root.render(
          createElement(FlatList<Item>, {
            ref,
            data,
            horizontal,
            numColumns: columns,
            keyExtractor: (item) => item.id,
            getItemLayout: declared
              ? (_data, index) => ({ length: 20, offset: index * 20 })
              : undefined,
            initialNumToRender: 3,
            maxToRenderPerBatch: 1,
            updateCellsBatchingPeriod: 60000,
            windowSize: 3,
            showsHorizontalScrollIndicator: false,
            showsVerticalScrollIndicator: false,
            style: horizontal
              ? { width: 50, height: 40, flexGrow: 0, flexShrink: 0 }
              : { width: 400, height: 50, flexGrow: 0, flexShrink: 0 },
            renderItem: () => {
              renders++;
              return createElement(View, {
                style: horizontal ? { width: 20, height: 20 } : { height: 20, width: 80 },
              });
            },
          }),
        );
        await settle(f.root);
      };
      try {
        await render();
        ref.current!.scrollToOffset({ offset: 20, animated: false });
        await settle(f.root);
        await render();
        ref.current!.scrollToOffset({ offset: 60, animated: false });
        await settle(f.root);
        data = data.map((item) => ({ id: "new-" + item.id }));
        await render();
        if (!declared) {
          ref.current!.scrollToOffset({ offset: 0, animated: false });
          await settle(f.root);
          ref.current!.scrollToOffset({ offset: 60, animated: false });
          await settle(f.root);
        }
        expect(renders).toBeLessThanOrEqual(budget);
      } finally {
        await f.dispose();
      }
    },
  );

  it("renders only newly mounted rows on scroll commits", async () => {
    const f = fixture(),
      ref = createRef<FlatListHandle>(),
      rendered: number[] = [];
    const data = Array.from({ length: 200 }, (_, index) => ({ id: String(index) }));
    try {
      f.root.render(
        createElement(FlatList<Item>, {
          ref,
          data,
          keyExtractor: (item) => item.id,
          getItemLayout: (_data, index) => ({ length: 20, offset: index * 20 }),
          initialNumToRender: 4,
          updateCellsBatchingPeriod: 60000,
          style: { width: 400, height: 60, flexGrow: 0 },
          renderItem: ({ item, index }) => {
            rendered.push(index);
            return createElement(View, { nativeID: "row-" + item.id, style: { height: 20 } });
          },
        }),
      );
      await settle(f.root);
      for (let step = 1; step <= 20; step++) {
        const before = new Set(f.ids());
        rendered.length = 0;
        ref.current!.scrollToOffset({ offset: step * 20, animated: false });
        await settle(f.root);
        const added = f.ids().filter((id) => !before.has(id));
        // StrictMode renders each new cell twice; retained cells do not render.
        expect(rendered.length).toBe(added.length * 2);
        expect(new Set(rendered.map((index) => "row-" + index))).toEqual(new Set(added));
      }
    } finally {
      await f.dispose();
    }
  });

  it("re-renders retained cells when renderItem, extraData or the separator changes", async () => {
    const f = fixture();
    const data = Array.from({ length: 50 }, (_, index) => ({ id: String(index) }));
    const labels = new Map<string, string>();
    let renders = 0,
      mounts = 0;
    function Row({ id, label }: { id: string; label: string }) {
      useLayoutEffect(() => {
        mounts++;
      }, []);
      labels.set(id, label);
      return createElement(View, { nativeID: "row-" + id, style: { height: 20 } });
    }
    const separatorA = () => createElement(View, { style: { height: 1 } }),
      separatorB = () => createElement(View, { style: { height: 2 } });
    const renderItemFor =
      (label: string): FlatListProps<Item>["renderItem"] =>
      ({ item }) => {
        renders++;
        return createElement(Row, { id: item.id, label });
      };
    const stable = renderItemFor("a");
    const render = async (props: Partial<FlatListProps<Item>>) => {
      f.root.render(
        createElement(FlatList<Item>, {
          data,
          keyExtractor: (item) => item.id,
          initialNumToRender: 5,
          updateCellsBatchingPeriod: 60000,
          ItemSeparatorComponent: separatorA,
          style: { width: 400, height: 100, flexGrow: 0 },
          renderItem: stable,
          ...props,
        }),
      );
      await settle(f.root);
    };
    try {
      await render({});
      const mounted = f.ids().length,
        initialMounts = mounts;
      expect(mounted).toBeGreaterThan(0);
      expect(mounted).toBeLessThan(data.length);
      renders = 0;
      await render({});
      expect(renders).toBe(0);
      await render({ renderItem: renderItemFor("b") });
      expect(renders).toBe(mounted * 2);
      expect(labels.get("0")).toBe("b");
      renders = 0;
      await render({ renderItem: stable });
      expect(renders).toBe(mounted * 2);
      renders = 0;
      await render({ renderItem: stable, extraData: 1 });
      expect(renders).toBe(mounted * 2);
      renders = 0;
      await render({ renderItem: stable, extraData: 1, ItemSeparatorComponent: separatorB });
      // The last mounted row has a separator too, as more rows follow it.
      expect(renders).toBe(mounted * 2);
      expect(mounts).toBe(initialMounts);
    } finally {
      await f.dispose();
    }
  });
});
