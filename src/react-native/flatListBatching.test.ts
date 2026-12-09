import { createElement, createRef, forwardRef, useImperativeHandle, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { ScrollView, type ScrollViewHandle, type ScrollViewProps } from "./scrollView";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle } from "./flatList";
import { View, Pressable } from "./primitives";
import { NativeInput } from "./NativeInput";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { InteractionManager } from "./interactionManager";
import type { NativeViewHandle } from "./nativeViewHandle";

const warnings = developmentWarnings();
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 5; index++) {
    await root.whenCommitted();
    root.flush();
  }
};

function fixture(height = 40) {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height },
    strictMode: true,
    input,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (text: string) => text.length * 8 }),
    },
  });
  const list = createRef<FlatListHandle>();
  const items = Array.from({ length: 100 }, (_, index) => String(index));
  const render = (data = items, batch = 2, period = 50) =>
    root.render(
      createElement(FlatList<string>, {
        ref: list,
        data,
        keyExtractor: (item) => item,
        renderItem: ({ item }) =>
          createElement(View, { nativeID: `row-${item}`, style: { height: 20 } }),
        getItemLayout: (_data, index) => ({ index, length: 20, offset: index * 20 }),
        initialNumToRender: 2,
        maxToRenderPerBatch: batch,
        updateCellsBatchingPeriod: period,
        windowSize: 7,
        showsVerticalScrollIndicator: false,
        style: { width: 400, height },
      }),
    );
  const rows = () =>
    [...scene.nodes.values()].filter((node) => String(node.fields.id).startsWith("row-"));
  return { scene, root, list, items, render, rows, input };
}

afterEach(() => vi.useRealTimers());

describe("incremental keyed collection rendering", () => {
  it("does not select an offscreen row as an anchor while the header fills the viewport", async () => {
    const f = fixture(),
      header = createRef<NativeViewHandle>();
    const render = (data: string[]) =>
      f.root.render(
        createElement(FlatList<string>, {
          data,
          keyExtractor: (item) => item,
          renderItem: ({ item }) =>
            createElement(View, { nativeID: `row-${item}`, style: { height: 20 } }),
          getItemLayout: (_data, index) => ({ length: 20, offset: index * 20 }),
          maintainVisibleContentPosition: { minIndexForVisible: 0 },
          ListHeaderComponent: createElement(View, { ref: header, style: { height: 60 } }),
          showsVerticalScrollIndicator: false,
          style: { width: 400, height: 40 },
        }),
      );
    try {
      render(f.items);
      await settle(f.root);
      const positions: number[] = [];
      header.current!.measureInWindow((_x, y) => positions.push(y));
      render(["prepended", ...f.items]);
      await settle(f.root);
      header.current!.measureInWindow((_x, y) => positions.push(y));
      expect(positions).toEqual([0, 0]);
    } finally {
      f.root.unmount();
      f.input.dispose();
    }
  });

  it("fills the visible viewport immediately even when its rows exceed the offscreen batch budget", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture(120);
    try {
      f.render();
      await settle(f.root);
      expect(f.rows().map((node) => node.fields.id)).toEqual([
        "row-0",
        "row-1",
        "row-2",
        "row-3",
        "row-4",
        "row-5",
      ]);
      await vi.advanceTimersByTimeAsync(51);
      await settle(f.root);
      expect(f.rows()).toHaveLength(8);
    } finally {
      f.root.unmount();
      f.input.dispose();
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("replaces queued work when the batch limit and interval change", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture();
    try {
      f.render();
      await settle(f.root);
      f.render(f.items, 3, 10);
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(9);
      await settle(f.root);
      expect(f.rows()).toHaveLength(2);
      for (const count of [5, 8, 9]) {
        await vi.advanceTimersByTimeAsync(11);
        await settle(f.root);
        expect(f.rows()).toHaveLength(count);
      }
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      f.root.unmount();
      f.input.dispose();
    }
  });

  it("keeps focus and gives Select release priority over an offscreen batch", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture(),
      presses: string[] = [];
    try {
      f.root.render(
        createElement(FlatList<string>, {
          data: f.items,
          keyExtractor: (item) => item,
          renderItem: ({ item }) =>
            createElement(Pressable, {
              nativeID: `row-${item}`,
              onPress: () => presses.push(item),
              style: { height: 20 },
            }),
          getItemLayout: (_data, index) => ({ length: 20, offset: index * 20 }),
          initialNumToRender: 2,
          maxToRenderPerBatch: 2,
          windowSize: 7,
          showsVerticalScrollIndicator: false,
          style: { width: 400, height: 40 },
        }),
      );
      await settle(f.root);
      const first = f.rows()[0];
      f.scene.emit(first, "focusedChild", "row-0");
      await vi.advanceTimersByTimeAsync(25);
      f.input.dispatch({ key: "select", phase: "down" });
      await vi.advanceTimersByTimeAsync(26);
      await settle(f.root);
      expect(f.rows()).toHaveLength(process.env.RNR_TEST_ENGINE === "direct" ? 2 : 4);
      expect(f.rows()[0]).toBe(first);
      expect(f.input.focusedID).toBe("row-0");
      f.input.dispatch({ key: "select", phase: "up" });
      expect(presses).toEqual(["0"]);
      await vi.advanceTimersByTimeAsync(2);
      await settle(f.root);
      expect(f.rows()).toHaveLength(4);
      expect(f.rows()[0]).toBe(first);
      expect(f.input.focusedID).toBe("row-0");
    } finally {
      f.root.unmount();
      f.input.dispose();
    }
    expect(f.scene.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("holds covered Direct overscan for native focus and preserves the Planned batch", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture(),
      rendered = new Set<string>();
    const direct = process.env.RNR_TEST_ENGINE === "direct";
    const renderItem = ({ item }: { item: string }) => {
      rendered.add(item);
      return createElement(Pressable, {
        nativeID: `row-${item}`,
        style: { height: 20 },
        onPress() {},
      });
    };
    const render = (covered: boolean) =>
      f.root.render(
        createElement(
          View,
          { style: { display: covered ? "none" : "flex" } },
          createElement(FlatList<string>, {
            data: f.items,
            keyExtractor: (item) => item,
            renderItem,
            getItemLayout: (_data, index) => ({ length: 20, offset: index * 20 }),
            initialNumToRender: 2,
            maxToRenderPerBatch: 2,
            windowSize: 7,
            showsVerticalScrollIndicator: false,
            style: { width: 400, height: 40 },
          }),
        ),
      );
    try {
      render(false);
      await settle(f.root);
      const first = f.rows()[0];
      expect([...rendered]).toEqual(["0", "1"]);
      render(true);
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(101);
      await settle(f.root);
      expect([...rendered]).toEqual(direct ? ["0", "1"] : ["0", "1", "2", "3"]);
      render(false);
      await settle(f.root);
      f.input.requestFocus("row-0");
      expect(f.input.focusRequestPending).toBe(true);
      await vi.advanceTimersByTimeAsync(3);
      expect([...rendered]).toEqual(direct ? ["0", "1"] : ["0", "1", "2", "3", "4", "5"]);
      f.scene.emit(first, "focusedChild", "row-0");
      await vi.advanceTimersByTimeAsync(3);
      await settle(f.root);
      expect(f.input.focusedID).toBe("row-0");
      expect([...rendered]).toEqual(direct ? ["0", "1", "2", "3"] : ["0", "1", "2", "3", "4", "5"]);
      expect(f.rows()[0]).toBe(first);
    } finally {
      f.root.unmount();
      f.input.dispose();
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps native focus when chapters return ahead of a mounted part", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture(60);
    const render = (data: string[]) =>
      f.root.render(
        createElement(FlatList<string>, {
          data,
          keyExtractor: (item) => item,
          renderItem: ({ item }) =>
            createElement(Pressable, { nativeID: `row-${item}`, style: { height: 20 } }),
          getItemLayout: (_data, index) => ({ index, length: 20, offset: index * 20 }),
          initialNumToRender: 2,
          maxToRenderPerBatch: 1,
          showsVerticalScrollIndicator: false,
          style: { width: 400, height: 60 },
        }),
      );
    try {
      render(["part-one", "part-two"]);
      await settle(f.root);
      const focus = f.rows().find((node) => node.fields.id === "row-part-two")!;
      f.scene.emit(focus, "focusedChild", "row-part-two");
      expect(f.input.focusedID).toBe("row-part-two");

      render(["chapter-one", "chapter-two", "part-one", "part-two"]);
      await settle(f.root);

      expect(f.rows().find((node) => node.fields.id === "row-part-two")).toBe(focus);
      expect(f.input.focusedID).toBe("row-part-two");
    } finally {
      f.root.unmount();
      f.input.dispose();
    }
  });

  it("starts at a declared initial item after the header and content inset are measured", async () => {
    const f = fixture();
    const data = f.items;
    const target = createRef<NativeViewHandle>();
    const header = createRef<NativeViewHandle>();
    try {
      f.root.render(
        createElement(FlatList<string>, {
          ref: f.list,
          data,
          initialScrollIndex: 50,
          initialNumToRender: 2,
          getItemLayout: (_data, index) => ({ index, length: 20, offset: index * 20 }),
          renderItem: ({ item }) =>
            createElement(View, {
              ref: item === "50" ? target : undefined,
              nativeID: `row-${item}`,
              style: { height: 20 },
            }),
          ListHeaderComponent: createElement(View, { ref: header, style: { height: 30 } }),
          contentContainerStyle: { paddingTop: 10 },
          showsVerticalScrollIndicator: false,
          style: { width: 400, height: 40 },
        }),
      );
      await settle(f.root);
      expect(f.rows().map((node) => node.fields.id)).toContain("row-50");
      const row = f.rows().find((node) => node.fields.id === "row-50")!;
      expect(row.fields.translation).toEqual([0, 0]);
      const positions: number[] = [];
      target.current!.measureInWindow((_x, y) => positions.push(y));
      expect(positions).toEqual([0]);
      const before = row;
      f.list.current!.scrollToOffset({ offset: 0, animated: false });
      await settle(f.root);
      const headerPositions: number[] = [];
      header.current!.measureInWindow((_x, y) => headerPositions.push(y));
      expect(headerPositions).toEqual([10]);
      expect(f.rows().includes(before)).toBe(false);
      // Header plus leading inset fills this viewport at offset zero. The
      // first data row becomes visible after crossing that measured extent.
      f.list.current!.scrollToOffset({ offset: 40, animated: false });
      await settle(f.root);
      expect(f.rows().some((node) => node.fields.id === "row-0")).toBe(true);
    } finally {
      f.root.unmount();
    }
    expect(f.scene.nodes.size).toBe(1);
  });

  it("preserves the first eligible visible anchor and ignores rows below the configured minimum", async () => {
    const f = fixture();
    const prepend = createRef<NativeViewHandle>(),
      targetRef = createRef<NativeViewHandle>();
    const render = (data: string[]) =>
      f.root.render(
        createElement(FlatList<string>, {
          ref: f.list,
          data,
          keyExtractor: (item) => item,
          getItemLayout: (_data, index) => ({ index, length: 20, offset: index * 20 }),
          renderItem: ({ item }) =>
            createElement(View, {
              ref: item === "first-prepend" ? prepend : item === "4" ? targetRef : undefined,
              nativeID: `row-${item}`,
              style: { height: 20 },
            }),
          maintainVisibleContentPosition: { minIndexForVisible: 3 },
          initialNumToRender: 2,
          showsVerticalScrollIndicator: false,
          style: { width: 400, height: 40 },
        }),
      );
    try {
      render(f.items);
      await settle(f.root);
      render(["first-prepend", ...f.items]);
      await settle(f.root);
      expect(f.rows().map((node) => node.fields.id)).toContain("row-first-prepend");
      const leading: number[] = [];
      prepend.current!.measureInWindow((_x, y) => leading.push(y));
      expect(leading).toEqual([0]);
      f.list.current!.scrollToIndex({ index: 5, animated: false });
      await settle(f.root);
      const target = f.rows().find((node) => node.fields.id === "row-4")!;
      const positions: number[] = [];
      targetRef.current!.measureInWindow((_x, y) => positions.push(y));
      render(["second-prepend", "first-prepend", ...f.items]);
      await settle(f.root);
      targetRef.current!.measureInWindow((_x, y) => positions.push(y));
      expect(positions).toEqual([0, 0]);
      expect(f.rows().find((node) => node.fields.id === "row-4")).toBe(target);
    } finally {
      f.root.unmount();
    }
    expect(f.scene.nodes.size).toBe(1);
  });

  it("bounds offscreen additions per delayed batch and retains existing native row identity", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture();
    try {
      f.render();
      await settle(f.root);
      expect(f.rows().map((node) => node.fields.id)).toEqual(["row-0", "row-1"]);
      const first = f.rows()[0];
      await vi.advanceTimersByTimeAsync(49);
      await settle(f.root);
      expect(f.rows()).toHaveLength(2);
      for (const count of [4, 6, 8, 9]) {
        await vi.advanceTimersByTimeAsync(51);
        await settle(f.root);
        expect(f.rows()).toHaveLength(count);
        expect(f.rows()[0]).toBe(first);
      }
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      f.root.unmount();
    }
    expect(f.scene.nodes.size).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a retiring edge row until the window lags too far, then retires it with the additions", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture();
    const has = (index: number) => f.rows().some((node) => node.fields.id === `row-${index}`);
    async function scrollTo(offset: number) {
      f.list.current!.scrollToOffset({ offset, animated: false });
      await settle(f.root);
    }
    try {
      f.render();
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(400);
      await settle(f.root);
      await scrollTo(140);
      await vi.advanceTimersByTimeAsync(400);
      await settle(f.root);
      expect(has(0)).toBe(true);
      expect(has(8)).toBe(true);
      expect(has(9)).toBe(true);

      // Rows 0-15 are mounted. One row on, the old edge row and the missing
      // far row can wait: the scroll itself moves the rows that are there.
      await scrollTo(160);
      await vi.advanceTimersByTimeAsync(300);
      await settle(f.root);
      expect(has(0)).toBe(true);
      expect(has(15)).toBe(true);
      expect(has(16)).toBe(false);
      // The visible rows and their neighbours are mounted for focus.
      for (let index = 7; index <= 10; index++) expect(has(index)).toBe(true);
      // After the quiet period the window is complete: rows 1-16.
      await vi.advanceTimersByTimeAsync(300);
      await settle(f.root);
      expect(has(0)).toBe(false);
      expect(has(16)).toBe(true);

      // Five rows on is past half the overscan, so batches follow at once.
      await scrollTo(240);
      await vi.advanceTimersByTimeAsync(400);
      await settle(f.root);
      expect(has(0)).toBe(false);
      expect(has(4)).toBe(false);
      expect(has(5)).toBe(true);
      expect(has(20)).toBe(true);
    } finally {
      f.root.unmount();
      f.input.dispose();
    }
    expect(f.scene.nodes.size).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the next focusable row mounted during successive scrolls before the overscan timer", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture();
    const find = (index: number) => f.rows().find((node) => node.fields.id === `row-${index}`);
    try {
      f.root.render(
        createElement(FlatList<string>, {
          ref: f.list,
          data: f.items,
          keyExtractor: (item) => item,
          renderItem: ({ item, index }) =>
            createElement(Pressable, {
              nativeID: `row-${item}`,
              onFocus() {
                if (index > 1)
                  f.list.current!.scrollToOffset({ offset: (index - 1) * 20, animated: false });
              },
              style: { width: 40, height: 20 },
            }),
          getItemLayout: (_data, index) => ({ length: 20, offset: index * 20 }),
          initialNumToRender: 2,
          maxToRenderPerBatch: 2,
          updateCellsBatchingPeriod: 50,
          showsVerticalScrollIndicator: false,
          style: { width: 400, height: 40 },
        }),
      );
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(51);
      await settle(f.root);
      expect(f.rows()).toHaveLength(4);
      f.scene.emit(find(0)!, "focusedChild", "row-0");
      for (let index = 1; index <= 6; index++) {
        const next = find(index);
        expect(next, `destination ${index} should already be mounted`).toBeDefined();
        expect(f.input.dispatch({ key: "down", phase: "down" })).toBe(true);
        expect(next!.fields.gainFocus).toBe(true);
        f.scene.emit(next!, "focusedChild", `row-${index}`);
        await settle(f.root);
        expect(f.input.focusedID).toBe(`row-${index}`);
      }
    } finally {
      f.root.unmount();
      f.input.dispose();
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("prioritizes a distant visible destination and retires batches for an obsolete data window", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture();
    try {
      f.render();
      await settle(f.root);
      f.list.current!.scrollToIndex({ index: 50, animated: false });
      await settle(f.root);
      expect(f.rows().map((node) => node.fields.id)).toEqual(["row-50", "row-51"]);
      await vi.advanceTimersByTimeAsync(51);
      await settle(f.root);
      expect(f.rows()).toHaveLength(4);
      f.render(["replacement-a", "replacement-b", "replacement-c"]);
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(500);
      await settle(f.root);
      expect(f.rows().every((node) => String(node.fields.id).startsWith("row-replacement-"))).toBe(
        true,
      );
      expect(f.rows()).toHaveLength(3);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      f.root.unmount();
    }
    expect(f.scene.nodes.size).toBe(1);
    expect(f.scene.listenerCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("defers offscreen work through explicit interactions and cancels it when the root retires", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const f = fixture(),
      interaction = InteractionManager.createInteractionHandle();
    try {
      f.render();
      await settle(f.root);
      await vi.advanceTimersByTimeAsync(200);
      await settle(f.root);
      expect(f.rows()).toHaveLength(2);
      InteractionManager.clearInteractionHandle(interaction);
      await vi.advanceTimersByTimeAsync(1);
      await settle(f.root);
      expect(f.rows()).toHaveLength(4);
      f.root.unmount();
      await vi.advanceTimersByTimeAsync(500);
      expect(f.scene.nodes.size).toBe(1);
      expect(f.scene.listenerCount).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      InteractionManager.clearInteractionHandle(interaction);
      f.root.unmount();
    }
  });
});

it("uses the actual window after a deferred initial scroll command is refused", async () => {
  const f = fixture();
  const offsets: number[] = [],
    attempted: number[] = [];
  let refusing = true;
  const FaultyScroll = forwardRef<ScrollViewHandle, ScrollViewProps>((props, ref) => {
    const native = useRef<ScrollViewHandle>(null);
    useImperativeHandle(ref, () => ({
      ...native.current!,
      scrollTo(options, y, animated) {
        if (typeof options === "object" && options?.y !== undefined) {
          attempted.push(options.y);
          if (refusing) throw Error("initial scroll command was refused");
        }
        native.current!.scrollTo(options, y, animated);
      },
    }));
    return createElement(ScrollView, { ...props, ref: native });
  });
  try {
    f.root.render(
      createElement(FlatList<string>, {
        ref: f.list,
        data: f.items,
        initialScrollIndex: 50,
        initialNumToRender: 2,
        getItemLayout: (_data, index) => ({ index, length: 20, offset: index * 20 }),
        renderItem: ({ item }) =>
          createElement(View, {
            nativeID: `row-${item}`,
            style: { height: 20 },
          }),
        renderScrollComponent: (props) => createElement(FaultyScroll, props),
        onScroll: (event) => offsets.push(event.nativeEvent.contentOffset.y),
        showsVerticalScrollIndicator: false,
        style: { width: 400, height: 40 },
      }),
    );
    await settle(f.root);
    expect(attempted).toEqual([1000]);
    expect(offsets.at(-1) ?? 0).toBe(0);
    const visible = f.rows().map((node) => node.fields.id);
    expect(visible).toContain("row-0");
    expect(visible).not.toContain("row-50");
    expect(warnings.count("C05_LIST_SCROLL_COMMAND")).toBe(1);
    refusing = false;
    f.list.current!.scrollToOffset({ offset: 120, animated: false });
    await settle(f.root);
    expect(attempted).toEqual([1000, 120]);
    expect(offsets.at(-1)).toBe(120);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("releases the forced end window if a measured end correction is refused", async () => {
  const f = fixture();
  const offsets: number[] = [];
  let endCalls = 0;
  const FaultyScroll = forwardRef<ScrollViewHandle, ScrollViewProps>((props, ref) => {
    const native = useRef<ScrollViewHandle>(null);
    useImperativeHandle(ref, () => ({
      ...native.current!,
      scrollToEnd() {
        if (++endCalls > 1) throw Error("the measured end correction was refused");
        native.current!.scrollTo({ y: 120, animated: false });
      },
    }));
    return createElement(ScrollView, { ...props, ref: native });
  });
  try {
    f.root.render(
      createElement(FlatList<string>, {
        ref: f.list,
        data: f.items,
        initialNumToRender: 2,
        windowSize: 1,
        getItemLayout: (_data, index) => ({ index, length: 20, offset: index * 20 }),
        renderItem: ({ item }) =>
          createElement(View, { nativeID: `row-${item}`, style: { height: 20 } }),
        renderScrollComponent: (props) => createElement(FaultyScroll, props),
        onScroll: (event) => offsets.push(event.nativeEvent.contentOffset.y),
        showsVerticalScrollIndicator: false,
        style: { width: 400, height: 40 },
      }),
    );
    await settle(f.root);
    f.list.current!.scrollToEnd({ animated: false });
    await settle(f.root);
    expect(endCalls).toBe(2);
    expect(offsets.at(-1)).toBe(120);
    expect(warnings.count("C05_LIST_SCROLL_COMMAND")).toBe(1);
    await vi.waitFor(() => expect(f.rows().some((node) => node.fields.id === "row-6")).toBe(true));
    expect(f.rows().map((node) => node.fields.id)).not.toContain("row-99");
    f.list.current!.scrollToOffset({ offset: 300, animated: false });
    await settle(f.root);
    expect(offsets.at(-1)).toBe(300);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it.each([
  { refusal: "initial", command: 2, actual: 120, row: "new-6", attempts: [120, 360] },
  { refusal: "remeasured", command: 3, actual: 360, row: "6", attempts: [120, 360, 360] },
])("keeps list observations live when $refusal anchor scrolling is refused", async (fault) => {
  const f = fixture();
  const offsets: number[] = [];
  const contentSizes: number[] = [];
  const attempted: number[] = [];
  const FaultyScroll = forwardRef<ScrollViewHandle, ScrollViewProps>((props, ref) => {
    const native = useRef<ScrollViewHandle>(null);
    useImperativeHandle(ref, () => ({
      ...native.current!,
      scrollTo(options, y, animated) {
        if (typeof options === "object" && options?.y !== undefined) {
          attempted.push(options.y);
          if (attempted.length === fault.command) throw Error("keyed anchor scroll refused");
        }
        native.current!.scrollTo(options, y, animated);
      },
    }));
    return createElement(ScrollView, { ...props, ref: native });
  });
  const render = (data: string[]) =>
    f.root.render(
      createElement(FlatList<string>, {
        ref: f.list,
        data,
        keyExtractor: (item) => item,
        initialNumToRender: 2,
        windowSize: 1,
        maintainVisibleContentPosition: { minIndexForVisible: 0 },
        getItemLayout: (_data, index) => ({ index, length: 20, offset: index * 20 }),
        renderItem: ({ item }) =>
          createElement(View, { nativeID: `row-${item}`, style: { height: 20 } }),
        renderScrollComponent: (props) => createElement(FaultyScroll, props),
        onScroll: (event) => offsets.push(event.nativeEvent.contentOffset.y),
        onContentSizeChange: (_width, height) => contentSizes.push(height),
        showsVerticalScrollIndicator: false,
        style: { width: 400, height: 40 },
      }),
    );
  try {
    render(f.items);
    await settle(f.root);
    f.list.current!.scrollToOffset({ offset: 120, animated: false });
    await settle(f.root);
    expect(offsets.at(-1)).toBe(120);
    const prepended = Array.from({ length: 12 }, (_, index) => `new-${index}`);
    render([...prepended, ...f.items]);
    await settle(f.root);
    expect(attempted).toEqual(fault.attempts);
    expect(offsets.at(-1)).toBe(fault.actual);
    expect(warnings.count("C05_LIST_SCROLL_COMMAND")).toBe(1);
    expect(contentSizes.at(-1)).toBe(2240);
    await vi.waitFor(() =>
      expect(f.rows().some((node) => node.fields.id === `row-${fault.row}`)).toBe(true),
    );
    f.list.current!.scrollToOffset({ offset: 300, animated: false });
    await settle(f.root);
    expect(offsets.at(-1)).toBe(300);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});
