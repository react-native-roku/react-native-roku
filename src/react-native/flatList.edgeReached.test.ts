import { createElement, createRef } from "react";
import { describe, expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle, type FlatListProps } from "./flatList";
import { NativeInput } from "./NativeInput";
import { Pressable } from "./primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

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
const numbers = (count: number) => Array.from({ length: count }, (_, index) => index);

/** Items are 100 points long in a 300-point list, so the content is 100 * count. */
function fixture() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    ref = createRef<FlatListHandle>(),
    root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  const ends: number[] = [],
    starts: number[] = [];
  const render = async (
    count: number,
    props: Partial<FlatListProps<number>> & { id?: string } = {},
  ) => {
    const horizontal = props.horizontal === true;
    root.render(
      createElement(FlatList<number>, {
        ref,
        data: numbers(count),
        keyExtractor: (item) => String(item),
        renderItem: ({ item }) =>
          createElement(Pressable, {
            nativeID: "item-" + item,
            style: { width: 100, height: 100 },
          }),
        maxToRenderPerBatch: 50,
        updateCellsBatchingPeriod: 0,
        getItemLayout: (_data, index) => ({ length: 100, offset: 100 * index, index }),
        style: horizontal
          ? { width: 300, height: 100, flexGrow: 0 }
          : { width: 100, height: 300, flexGrow: 0 },
        onEndReached: ({ distanceFromEnd }) => ends.push(distanceFromEnd),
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
  return { ref, input, root, ends, starts, render, dispose };
}

const warnings = developmentWarnings();

it("keeps both edges and later pagination live through failed callbacks", async () => {
  const f = fixture();
  const props: Partial<FlatListProps<number>> = {
    onEndReached: ({ distanceFromEnd }) => {
      f.ends.push(distanceFromEnd);
      if (f.ends.length === 1) throw new Error("pagination threw");
      if (f.ends.length === 2) return Promise.reject(new Error("pagination rejected"));
    },
    onStartReached: ({ distanceFromStart }) => f.starts.push(distanceFromStart),
  };
  try {
    await f.render(8, props);
    await f.render(9, props);
    await f.render(9, props);
    await f.render(7, props);
    expect(f.ends).toEqual([500, 600, 400]);
    expect(f.starts).toEqual([0, 0, 0]);
    expect(warnings.count("C05_LIST_EDGE_CALLBACK")).toBe(1);
  } finally {
    f.dispose();
  }
});

describe("FlatList onEndReached", () => {
  it("fires once at the first layout when the content is within the default two viewports", async () => {
    const f = fixture();
    try {
      await f.render(8);
      // 800 content, 300 viewport: 500 from the end, inside 2 * 300.
      expect(f.ends).toEqual([500]);
      await f.render(8);
      expect(f.ends).toEqual([500]);
    } finally {
      f.dispose();
    }
  });

  it("waits until the list comes within the threshold, then fires once", async () => {
    const f = fixture();
    try {
      await f.render(20, { onEndReachedThreshold: 1 });
      expect(f.ends).toEqual([]);
      f.ref.current!.scrollToOffset({ offset: 1000, animated: false });
      await settle(f.root);
      expect(f.ends).toEqual([]);
      f.ref.current!.scrollToOffset({ offset: 1400, animated: false });
      await settle(f.root);
      expect(f.ends).toEqual([300]);
      f.ref.current!.scrollToOffset({ offset: 1500, animated: false });
      await settle(f.root);
      f.ref.current!.scrollToOffset({ offset: 1700, animated: false });
      await settle(f.root);
      expect(f.ends).toEqual([300]);
    } finally {
      f.dispose();
    }
  });

  it("fires again after the user scrolls back beyond the threshold", async () => {
    const f = fixture();
    try {
      await f.render(20, { onEndReachedThreshold: 1 });
      f.ref.current!.scrollToOffset({ offset: 1700, animated: false });
      await settle(f.root);
      expect(f.ends).toEqual([0]);
      f.ref.current!.scrollToOffset({ offset: 800, animated: false });
      await settle(f.root);
      f.ref.current!.scrollToOffset({ offset: 1700, animated: false });
      await settle(f.root);
      expect(f.ends).toEqual([0, 0]);
    } finally {
      f.dispose();
    }
  });

  it("fires again when more data arrives and the end is still near", async () => {
    const f = fixture();
    try {
      await f.render(8, { onEndReachedThreshold: 1 });
      expect(f.ends).toEqual([]);
      f.ref.current!.scrollToOffset({ offset: 500, animated: false });
      await settle(f.root);
      expect(f.ends).toEqual([0]);
      await f.render(10, { onEndReachedThreshold: 1 });
      expect(f.ends).toEqual([0, 200]);
      await f.render(40, { onEndReachedThreshold: 1 });
      // Far from the new end, so nothing is reported.
      expect(f.ends).toEqual([0, 200]);
    } finally {
      f.dispose();
    }
  });

  it("fires for content shorter than the viewport, with no distance left", async () => {
    const f = fixture();
    try {
      await f.render(2, { onEndReachedThreshold: 0 });
      expect(f.ends).toEqual([0]);
    } finally {
      f.dispose();
    }
  });

  it("does not fire without content", async () => {
    const f = fixture();
    try {
      await f.render(0);
      expect(f.ends).toEqual([]);
    } finally {
      f.dispose();
    }
  });

  it("measures a horizontal list along x", async () => {
    const f = fixture();
    try {
      await f.render(20, { horizontal: true, onEndReachedThreshold: 1 });
      expect(f.ends).toEqual([]);
      f.ref.current!.scrollToOffset({ offset: 1500, animated: false });
      await settle(f.root);
      expect(f.ends).toEqual([200]);
    } finally {
      f.dispose();
    }
  });

  it("counts rows, not items, when numColumns groups the data", async () => {
    const f = fixture();
    try {
      // Two columns of 50-wide items in 100-wide rows: 10 items are 5 rows, 500 long.
      await f.render(10, {
        numColumns: 2,
        onEndReachedThreshold: 0.5,
        renderItem: ({ item }) =>
          createElement(Pressable, { nativeID: "item-" + item, style: { width: 50, height: 100 } }),
        getItemLayout: (_data, index) => ({ length: 100, offset: 100 * index, index }),
      });
      // 500 content, 300 viewport, 200 from the end, beyond 0.5 * 300.
      expect(f.ends).toEqual([]);
      f.ref.current!.scrollToOffset({ offset: 100, animated: false });
      await settle(f.root);
      expect(f.ends).toEqual([100]);
    } finally {
      f.dispose();
    }
  });

  it("fires when focus moves through the items, and again after data arrives", async () => {
    const f = fixture();
    try {
      await f.render(10, { onEndReachedThreshold: 1 });
      expect(f.ends).toEqual([]);
      for (let item = 0; item <= 9; item++) {
        f.input.observeFocus("item-" + item, true);
        await settle(f.root);
      }
      // Focus on item 6 scrolls its bottom edge into view, 300 from the end.
      expect(f.ends).toEqual([300]);
      await f.render(20, { onEndReachedThreshold: 1 });
      expect(f.ends).toEqual([300]);
      // Let the list mount the new rows, as it does while the user is looking.
      await new Promise((resolve) => setTimeout(resolve, 600));
      await settle(f.root);
      for (let item = 10; item <= 19; item++) {
        f.input.observeFocus("item-" + item, true);
        await settle(f.root);
      }
      expect(f.ends).toEqual([300, 300]);
    } finally {
      f.dispose();
    }
  });

  it("reports a list of measured rows once, after the last row is measured", async () => {
    const f = fixture();
    try {
      await f.render(6, { getItemLayout: undefined, onEndReachedThreshold: 1 });
      expect(f.ends).toEqual([300]);
      await new Promise((resolve) => setTimeout(resolve, 600));
      await settle(f.root);
      expect(f.ends).toEqual([300]);
    } finally {
      f.dispose();
    }
  });

  it("stops calling after the callback is removed", async () => {
    const f = fixture();
    try {
      await f.render(20, { onEndReachedThreshold: 1 });
      await f.render(20, { onEndReachedThreshold: 1, onEndReached: undefined });
      f.ref.current!.scrollToOffset({ offset: 1700, animated: false });
      await settle(f.root);
      expect(f.ends).toEqual([]);
    } finally {
      f.dispose();
    }
  });
});

describe("FlatList onStartReached", () => {
  it("fires at the start, again after scrolling away and back, and ignores a far start", async () => {
    const f = fixture();
    try {
      const onStartReached = ({ distanceFromStart }: { distanceFromStart: number }) =>
        f.starts.push(distanceFromStart);
      await f.render(30, {
        onEndReached: undefined,
        onStartReached,
        onStartReachedThreshold: 1,
      });
      expect(f.starts).toEqual([0]);
      f.ref.current!.scrollToOffset({ offset: 1000, animated: false });
      await settle(f.root);
      expect(f.starts).toEqual([0]);
      f.ref.current!.scrollToOffset({ offset: 200, animated: false });
      await settle(f.root);
      expect(f.starts).toEqual([0, 200]);
    } finally {
      f.dispose();
    }
  });
});
