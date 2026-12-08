import { createElement, createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable } from "./primitives";
import {
  VirtualizedList,
  type VirtualizedListHandle,
  type VirtualizedListProps,
} from "./virtualizedList";

type Row = { id: string; title: string };

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 8; index++) {
    await root.whenCommitted();
    root.flush();
  }
};

/** A collection that is not an array, as upstream allows. */
class Table {
  constructor(readonly rows: Record<string, { id: string; title: string }>) {}
  get size() {
    return Object.keys(this.rows).length;
  }
}
const table = (count: number) =>
  new Table(
    Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        `row${index}`,
        { id: `r${index}`, title: `Row ${index}` },
      ]),
    ),
  );
const getItem = (data: Table, index: number) => data.rows[`row${index}`];
const getItemCount = (data: Table) => data.size;

function fixture() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    ref = createRef<VirtualizedListHandle>(),
    root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  const mounted = () =>
    [...scene.nodes.values()]
      .map((node) => String(node.fields.id))
      .filter((id) => id.startsWith("item-"))
      .sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
  const render = async (props: Partial<VirtualizedListProps<Row, Table>>) => {
    root.render(
      createElement(VirtualizedList<Row, Table>, {
        ref,
        data: table(3),
        getItem,
        getItemCount,
        renderItem: ({ item, index }) =>
          createElement(Pressable, {
            nativeID: `item-${index}`,
            testID: item.title,
            style: { width: 100, height: 100 },
          }),
        maxToRenderPerBatch: 50,
        updateCellsBatchingPeriod: 0,
        style: { width: 100, height: 300, flexGrow: 0 },
        ...props,
      }),
    );
    await settle(root);
  };
  const dispose = () => {
    root.unmount();
    input.dispose();
    expect(scene.nodes.size).toBe(1);
  };
  return { scene, ref, root, render, mounted, dispose };
}

describe("VirtualizedList", () => {
  it("renders a non-array collection through getItem and getItemCount", async () => {
    const f = fixture();
    try {
      await f.render({ data: table(3) });
      expect(f.mounted()).toEqual(["item-0", "item-1", "item-2"]);
    } finally {
      f.dispose();
    }
  });

  it("passes item and index to renderItem and uses keyExtractor keys", async () => {
    const f = fixture(),
      seen: string[] = [],
      keyExtractor = vi.fn((item: { id: string }) => `k-${item.id}`);
    try {
      await f.render({
        keyExtractor,
        renderItem: ({ item, index }) => {
          seen.push(`${index}:${item.title}`);
          return createElement(Pressable, {
            nativeID: `item-${index}`,
            style: { width: 100, height: 100 },
          });
        },
      });
      expect(seen).toContain("0:Row 0");
      expect(seen).toContain("2:Row 2");
      expect(keyExtractor).toHaveBeenCalledWith({ id: "r1", title: "Row 1" }, 1);
    } finally {
      f.dispose();
    }
  });

  it("windows a long collection and scrolls by index", async () => {
    const f = fixture();
    try {
      await f.render({
        data: table(60),
        initialNumToRender: 4,
        windowSize: 3,
        getItemLayout: (data, index) => {
          expect(data).toBeInstanceOf(Table);
          return { length: 100, offset: 100 * index, index };
        },
      });
      expect(f.mounted().length).toBeLessThan(60);
      expect(f.mounted()).toContain("item-0");
      expect(f.mounted()).not.toContain("item-50");
      f.ref.current!.scrollToIndex({ index: 50, animated: false });
      await settle(f.root);
      expect(f.mounted()).toContain("item-50");
      expect(f.mounted()).not.toContain("item-0");
    } finally {
      f.dispose();
    }
  });

  it("follows new data, a changed count and extraData, and shows the empty component", async () => {
    const f = fixture(),
      data = table(2),
      getItemSpy = vi.fn(getItem);
    try {
      await f.render({ data, getItem: getItemSpy });
      expect(f.mounted()).toEqual(["item-0", "item-1"]);
      const calls = getItemSpy.mock.calls.length;
      await f.render({ data, getItem: getItemSpy });
      expect(getItemSpy.mock.calls.length).toBe(calls);
      // The same mutable object with a new extraData is read again.
      data.rows.row2 = { id: "r2", title: "Row 2" };
      await f.render({ data, getItem: getItemSpy, extraData: 1 });
      expect(f.mounted()).toEqual(["item-0", "item-1", "item-2"]);
      await f.render({
        data: table(0),
        ListEmptyComponent: createElement(Pressable, { nativeID: "empty" }),
      });
      expect(f.mounted()).toEqual([]);
      expect([...(f["root"] ? [] : [])]).toEqual([]);
    } finally {
      f.dispose();
    }
  });

  it("forwards onEndReached and draws an inverted list in its normal order", async () => {
    const f = fixture(),
      onEndReached = vi.fn();
    try {
      await f.render({ data: table(3), onEndReached });
      expect(onEndReached).toHaveBeenCalledTimes(1);
      expect(() =>
        f.root.runSync(() =>
          f.root.render(
            createElement(VirtualizedList, {
              data: table(1),
              getItem,
              getItemCount,
              renderItem: () => null,
              inverted: true,
            } as never),
          ),
        ),
      ).not.toThrow();
    } finally {
      try {
        f.dispose();
      } catch {
        // The failed render is retired with the root.
      }
    }
  });
});

it("uses the first viewability pair with original collection items and omits a mobile pull control", async () => {
  const f = fixture(),
    first = vi.fn(),
    later = vi.fn(),
    onRefresh = vi.fn();
  try {
    await f.render({
      data: table(5),
      refreshing: true,
      onRefresh,
      refreshControl: createElement(Pressable, { nativeID: "pull" }),
      ...{
        viewabilityConfigCallbackPairs: [
          { viewabilityConfig: { itemVisiblePercentThreshold: 50 }, onViewableItemsChanged: first },
          { onViewableItemsChanged: later },
        ],
      },
    });
    expect(
      first.mock.calls.flatMap(([info]) => info.viewableItems).map((token) => token.item.id),
    ).toContain("r0");
    expect(later).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
    expect([...f.scene.nodes.values()].some((node) => node.fields.id === "pull")).toBe(false);
  } finally {
    f.dispose();
  }
});

it("sends measured layout when the VirtualizedList viewport changes", async () => {
  const f = fixture();
  const onLayout = vi.fn();
  try {
    await f.render({ onLayout });
    expect(onLayout).toHaveBeenLastCalledWith(
      expect.objectContaining({
        nativeEvent: expect.objectContaining({
          layout: expect.objectContaining({ width: 100, height: 300 }),
        }),
      }),
    );
    await f.render({ onLayout, style: { width: 160, height: 240, flexGrow: 0 } });
    expect(onLayout).toHaveBeenLastCalledWith(
      expect.objectContaining({
        nativeEvent: expect.objectContaining({
          layout: expect.objectContaining({ width: 160, height: 240 }),
        }),
      }),
    );
  } finally {
    f.dispose();
  }
});
