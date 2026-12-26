import { createElement, createRef, startTransition, Suspense, useState, useId } from "react";
import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { flexLayoutStatistics } from "../layout/flexLayout";
import { createNativeRoot } from "./createNativeRoot";
import type { NativeViewHandle } from "./nativeViewHandle";
import {
  observeScrollOffset,
  readScrollViewExtents,
  ScrollView,
  type ScrollViewHandle,
  type ScrollViewProps,
} from "./scrollView";
import { FlatList, type FlatListHandle } from "./flatList";
import { NativeInput } from "./NativeInput";
import { Pressable, View, Text } from "./primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

/** Counts Yoga calculations that had pending layout changes. */
function solveCounter() {
  let start = flexLayoutStatistics.solves;
  return {
    get calls() {
      return flexLayoutStatistics.solves - start;
    },
    clear() {
      start = flexLayoutStatistics.solves;
    },
  };
}

const text = {
  prepare() {},
  metrics: () => ({
    lineHeight: 20,
    width: (value: string) => value.length * 7,
  }),
};
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 5; index++) {
    await root.whenCommitted();
    root.flush();
  }
};
const warnings = developmentWarnings();

const contentLayoutCases: {
  name: string;
  props: Pick<ScrollViewProps, "horizontal" | "style" | "contentContainerStyle">;
  parentHeight?: number;
  viewport: number[];
  content: number[];
  firstChild: number[];
}[] = [
  {
    name: "horizontal viewport with a fixed height",
    props: { horizontal: true, style: { width: 160, height: 52, flexGrow: 0 } },
    viewport: [0, 0, 160, 52],
    content: [200, 52],
    firstChild: [0, 0, 100, 52],
  },
  {
    name: "horizontal viewport with an automatic width and a flex height",
    props: { horizontal: true, style: { flex: 1 } },
    parentHeight: 52,
    viewport: [0, 0, 160, 52],
    content: [200, 52],
    firstChild: [0, 0, 100, 52],
  },
  {
    name: "horizontal viewport that takes its height from content",
    props: { horizontal: true, style: { width: 160 } },
    viewport: [0, 0, 160, 20],
    content: [200, 20],
    firstChild: [0, 0, 100, 20],
  },
  {
    name: "horizontal viewport with an explicit content height",
    props: {
      horizontal: true,
      style: { width: 160, height: 52, flexGrow: 0 },
      contentContainerStyle: { height: 34 },
    },
    viewport: [0, 0, 160, 52],
    content: [200, 34],
    firstChild: [0, 0, 100, 34],
  },
  {
    name: "horizontal content that centers its children",
    props: {
      horizontal: true,
      style: { width: 160, height: 52, flexGrow: 0 },
      contentContainerStyle: { alignItems: "center" },
    },
    viewport: [0, 0, 160, 52],
    content: [200, 52],
    firstChild: [0, 26, 100, 0],
  },
  {
    name: "horizontal content that opts out of stretching",
    props: {
      horizontal: true,
      style: { width: 160, height: 52, flexGrow: 0 },
      contentContainerStyle: { alignSelf: "center" },
    },
    viewport: [0, 0, 160, 52],
    content: [200, 20],
    firstChild: [0, 16, 100, 20],
  },
  {
    name: "horizontal viewport and content with padding",
    props: {
      horizontal: true,
      style: { width: 160, height: 52, flexGrow: 0, paddingHorizontal: 8, paddingVertical: 6 },
      contentContainerStyle: { paddingHorizontal: 4, paddingVertical: 3 },
    },
    viewport: [0, 0, 160, 52],
    content: [208, 40],
    firstChild: [12, 9, 100, 34],
  },
  {
    name: "vertical content that fills the padded viewport width",
    props: { style: { width: 52, height: 160, flexGrow: 0, paddingHorizontal: 6 } },
    viewport: [0, 0, 52, 160],
    content: [40, 200],
    firstChild: [6, 0, 40, 100],
  },
];

it.each(contentLayoutCases)("lays out a $name like React Native", async (fixture) => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { text, viewport: { width: 600, height: 400 } });
  const scroll = createRef<ScrollViewHandle>();
  const child = createRef<NativeViewHandle>();
  const contentSize = vi.fn();
  try {
    root.render(
      createElement(
        View,
        { style: { width: 160, height: fixture.parentHeight } },
        createElement(
          ScrollView,
          {
            ...fixture.props,
            ref: scroll,
            nativeID: "stretch-viewport",
            onContentSizeChange: contentSize,
          },
          createElement(View, {
            ref: child,
            style: fixture.props.horizontal ? { width: 100 } : { height: 100 },
          }),
          createElement(View, {
            style: fixture.props.horizontal ? { width: 100, height: 20 } : { height: 100 },
          }),
        ),
      ),
    );
    await settle(root);
    const viewport = [...scene.nodes.values()].find(
      (node) => node.fields.id === "stretch-viewport",
    );
    const firstChild = vi.fn();
    child.current!.measureLayout(scroll.current!, firstChild);
    expect(viewport?.fields.clippingRect).toEqual(fixture.viewport);
    expect(contentSize).toHaveBeenLastCalledWith(...fixture.content);
    expect(firstChild).toHaveBeenCalledWith(...fixture.firstChild);
  } finally {
    root.unmount();
  }
});

it.each([false, true])(
  "measures wrapped scroll content in an auto-sized parent (horizontal: %s)",
  async (horizontal) => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { text, viewport: { width: 600, height: 400 } });
    try {
      root.render(
        createElement(
          View,
          { style: { flex: 1, flexDirection: horizontal ? "row" : "column" } },
          createElement(
            View,
            null,
            createElement(
              ScrollView,
              { horizontal, nativeID: "auto-viewport" },
              createElement(View, { style: horizontal ? { width: 100 } : { height: 100 } }),
              createElement(
                View,
                {
                  style: horizontal
                    ? { flex: 1, flexDirection: "column", flexWrap: "wrap", height: 400 }
                    : { flex: 1, flexDirection: "row", flexWrap: "wrap", width: 400 },
                },
                Array.from({ length: 4 }, (_, index) =>
                  createElement(View, {
                    key: index,
                    style: horizontal ? { width: 60, height: 200 } : { width: 200, height: 60 },
                  }),
                ),
              ),
            ),
          ),
        ),
      );
      await settle(root);
      const viewport = [...scene.nodes.values()].find((node) => node.fields.id === "auto-viewport");
      expect(viewport?.fields.clippingRect).toEqual(
        horizontal ? [0, 0, 220, 400] : [0, 0, 600, 220],
      );
    } finally {
      root.unmount();
    }
  },
);

it("keeps nested virtualized lists clipped to their viewport on both axes", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { text, viewport: { width: 600, height: 400 } });
  const items = Array.from({ length: 1_000 }, (_, index) => index);
  try {
    root.render(
      createElement(FlatList<number>, {
        data: items,
        nativeID: "rows",
        style: { width: 200, height: 160, flexGrow: 0, flexShrink: 0 },
        getItemLayout: (_data, index) => ({ length: 80, offset: index * 80, index }),
        initialNumToRender: 2,
        windowSize: 3,
        renderItem: ({ item: row }) =>
          createElement(FlatList<number>, {
            data: items,
            horizontal: true,
            nativeID: `row-${row}`,
            style: { width: 200, height: 80, flexGrow: 0, flexShrink: 0 },
            getItemLayout: (_data, index) => ({ length: 40, offset: index * 40, index }),
            initialNumToRender: 5,
            windowSize: 3,
            renderItem: ({ item: card }) =>
              createElement(View, {
                nativeID: `card-${row}-${card}`,
                style: { width: 40, height: 80 },
              }),
          }),
      }),
    );
    await settle(root);
    const elements = [...scene.nodes.values()];
    const clip = (id: string) =>
      elements.find((node) => node.fields.id === id)?.fields.clippingRect;
    const ids = elements.map((node) => String(node.fields.id));
    expect(clip("rows")).toEqual([0, 0, 200, 160]);
    expect(clip("row-0")).toEqual([0, 0, 200, 80]);
    expect(ids).toContain("card-1-4");
    expect(ids.filter((id) => id.startsWith("row-")).length).toBeLessThan(10);
    expect(ids.filter((id) => id.startsWith("card-0-")).length).toBeLessThan(20);
  } finally {
    root.unmount();
  }
});

it.each(["scroll", "list"] as const)(
  "keeps a %s scroll and geometry live through callback faults",
  async (kind) => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { text, viewport: { width: 800, height: 300 } });
    const scroll = createRef<ScrollViewHandle>();
    const list = createRef<FlatListHandle>();
    const offsets: number[] = [];
    const sizes: number[] = [];
    const callbacks = {
      style: { width: 200, height: 100, flexGrow: 0, flexShrink: 0 },
      onContentSizeChange: (_width: number, height: number) => {
        sizes.push(height);
        throw new Error("content size callback threw");
      },
      onScroll: ({ nativeEvent }: { nativeEvent: { contentOffset: { y: number } } }) => {
        const offset = nativeEvent.contentOffset.y;
        offsets.push(offset);
        if (offset === 100) throw new Error("scroll observer threw");
        if (offset === 200) return Promise.reject(new Error("scroll observer rejected"));
      },
    };
    try {
      root.render(
        kind === "scroll"
          ? createElement(
              ScrollView,
              { ...callbacks, ref: scroll },
              createElement(View, { style: { width: 200, height: 400 } }),
            )
          : createElement(FlatList<number>, {
              ...callbacks,
              ref: list,
              data: [0, 1, 2, 3],
              renderItem: () => createElement(View, { style: { height: 100 } }),
              getItemLayout: (_data, index) => ({ length: 100, offset: 100 * index, index }),
            }),
      );
      await settle(root);
      for (const offset of [100, 200, 300]) {
        if (kind === "scroll") scroll.current!.scrollTo({ y: offset, animated: false });
        else list.current!.scrollToOffset({ offset, animated: false });
        await settle(root);
      }
      expect(sizes).toContain(400);
      expect(offsets.slice(-3)).toEqual([100, 200, 300]);
      expect(warnings.count("C05_SCROLL_CALLBACK")).toBe(1);
    } finally {
      root.unmount();
    }
  },
);

describe("native scrolling and keyed windows", () => {
  it("keeps paging on the visible axis while a horizontal replacement suspends", async () => {
    const root = createNativeRoot(new RecordingSceneGraph(), {
      text,
      viewport: { width: 100, height: 80 },
    });
    const ref = createRef<ScrollViewHandle>();
    let replace!: () => void;
    let pending!: () => void;
    const reachedBarrier = new Promise<void>((resolve) => {
      pending = resolve;
    });
    const suspended = new Promise<never>(() => {});
    function Barrier(): never {
      pending();
      throw suspended;
    }
    function Screen() {
      const [horizontal, setHorizontal] = useState(false);
      replace = () => setHorizontal(true);
      return createElement(
        Suspense,
        { fallback: null },
        createElement(
          ScrollView,
          { ref, horizontal, style: { width: 100, height: 80 } },
          createElement(View, { style: horizontal ? { width: 500 } : { height: 400 } }),
        ),
        horizontal ? createElement(Barrier) : null,
      );
    }
    try {
      root.render(createElement(Screen));
      await settle(root);
      const size = { viewport: 80, content: 400 };
      expect(readScrollViewExtents(ref.current)).toEqual(size);
      startTransition(replace);
      await reachedBarrier;
      expect(readScrollViewExtents(ref.current)).toEqual(size);
    } finally {
      root.unmount();
    }
  });

  it.each([true, false])("scrolls by one offset, horizontal %s", async (horizontal) => {
    const root = createNativeRoot(new RecordingSceneGraph(), {
      text,
      viewport: { width: 100, height: 100 },
    });
    const ref = createRef<ScrollViewHandle>();
    const offsets: number[] = [];
    try {
      root.render(
        createElement(
          ScrollView,
          {
            ref,
            horizontal,
            style: { width: 100, height: 100 },
            showsVerticalScrollIndicator: false,
            showsHorizontalScrollIndicator: false,
            onScroll: ({ nativeEvent }) =>
              offsets.push(nativeEvent.contentOffset[horizontal ? "x" : "y"]),
          },
          createElement(View, { style: horizontal ? { width: 400 } : { height: 400 } }),
        ),
      );
      await settle(root);
      const handle = ref.current!;
      handle.scrollTo(60);
      await settle(root);
      expect(offsets.at(-1)).toBe(60);
      handle.scrollTo();
      await settle(root);
      expect(offsets.at(-1)).toBe(0);
      handle.scrollTo(80, 90, false);
      await settle(root);
      expect(offsets.at(-1)).toBe(horizontal ? 80 : 90);
      handle.scrollToEnd(null as never);
      await settle(root);
      expect(offsets.at(-1)).toBe(300);
      handle.scrollTo(null as never);
      await settle(root);
      expect(offsets.at(-1)).toBe(0);
      expect(warnings.count("C05_SCROLL_OFFSET")).toBe(1);
    } finally {
      root.unmount();
    }
  });

  it("clamps bad offsets without converting them to text or reading unrelated fields", async () => {
    const root = createNativeRoot(new RecordingSceneGraph(), {
      text,
      viewport: { width: 100, height: 100 },
    });
    const ref = createRef<ScrollViewHandle>();
    const offsets: number[] = [];
    try {
      root.render(
        createElement(
          ScrollView,
          {
            ref,
            style: { width: 100, height: 100 },
            showsVerticalScrollIndicator: false,
            onScroll: ({ nativeEvent }) => offsets.push(nativeEvent.contentOffset.y),
          },
          createElement(View, { style: { height: 400 } }),
        ),
      );
      await settle(root);
      for (const y of ["private value" as unknown as number, Object.create(null) as number]) {
        ref.current!.scrollTo({ y: Infinity });
        await settle(root);
        expect(offsets.at(-1)).toBe(300);
        const options = {
          y,
          get unused() {
            throw Error("not part of scrollTo");
          },
        };
        ref.current!.scrollTo(options);
        await settle(root);
        expect(offsets.at(-1)).toBe(0);
      }
      expect(warnings.count("C05_SCROLL_OFFSET")).toBe(1);
      expect(warnings.all().join(" ")).not.toContain("private value");
    } finally {
      root.unmount();
    }
  });

  it("isolates offset observers during subscription, updates and release", async () => {
    const root = createNativeRoot(new RecordingSceneGraph(), {
      text,
      viewport: { width: 100, height: 100 },
    });
    const ref = createRef<ScrollViewHandle>();
    const offsets: number[] = [];
    try {
      root.render(
        createElement(
          ScrollView,
          { ref, style: { width: 100, height: 100 }, showsVerticalScrollIndicator: false },
          createElement(View, { style: { height: 400 } }),
        ),
      );
      await settle(root);
      const handle = ref.current!;
      const releaseFault = observeScrollOffset(handle, (value) => {
        if (value === 0) throw new Error("initial observation failed");
        return Promise.reject(new Error("update failed"));
      });
      const release = observeScrollOffset(handle, (value) => offsets.push(value));
      handle.scrollTo({ y: 100 });
      await settle(root);
      expect(offsets).toEqual([0, 100]);
      expect(warnings.count("C05_SCROLL_CALLBACK")).toBe(1);
      release!();
      releaseFault!();
      handle.scrollToEnd();
      await settle(root);
      expect(offsets).toEqual([0, 100]);
    } finally {
      root.unmount();
    }
  });

  it("retires the previous scroll owner when nativeID changes without a new key", async () => {
    const root = createNativeRoot(new RecordingSceneGraph(), {
      text,
      viewport: { width: 100, height: 100 },
    });
    const ref = createRef<ScrollViewHandle>();
    const offsets: number[] = [];
    const render = async (nativeID: string) => {
      root.render(
        createElement(
          ScrollView,
          {
            nativeID,
            ref,
            style: { width: 100, height: 100 },
            showsVerticalScrollIndicator: false,
            onScroll: ({ nativeEvent }) => offsets.push(nativeEvent.contentOffset.y),
          },
          createElement(View, { style: { height: 400 } }),
        ),
      );
      await settle(root);
      return ref.current!;
    };
    try {
      const old = await render("first");
      const listener = vi.fn();
      const release = observeScrollOffset(old, listener);
      const tag = old.getScrollableNode();
      expect(tag).toBeTypeOf("number");
      const current = await render("second");
      expect(current.nativeID).toBe("second");
      expect(current.getScrollableNode()).toBeTypeOf("number");
      expect(current.getScrollableNode()).not.toBe(tag);
      expect(old.getScrollableNode()).toBeNull();
      expect(observeScrollOffset(old, listener)).toBeUndefined();
      expect(readScrollViewExtents(old)).toBeUndefined();
      expect(readScrollViewExtents(current)).toEqual({ viewport: 100, content: 400 });
      offsets.length = 0;
      old.scrollToEnd();
      old.scrollTo({ y: 50 });
      await settle(root);
      expect(offsets).toEqual([]);
      expect(warnings.count("RETIRED_VIEW")).toBe(1);
      current.scrollTo({ y: 70 });
      await settle(root);
      expect(offsets.at(-1)).toBe(70);
      expect(listener).toHaveBeenCalledTimes(1);
      release!();
    } finally {
      root.unmount();
    }
  });

  it("retires the previous scroll owner when nativeID changes and the ref is dropped", async () => {
    const input = new NativeInput();
    const root = createNativeRoot(new RecordingSceneGraph(), {
      input,
      text,
      viewport: { width: 100, height: 100 },
    });
    const ref = createRef<ScrollViewHandle>();
    const offsets: number[] = [];
    const render = async (nativeID: string, attached: boolean) => {
      root.render(
        createElement(
          ScrollView,
          {
            nativeID,
            ...(attached && { ref }),
            style: { width: 100, height: 100 },
            showsVerticalScrollIndicator: false,
            onScroll: ({ nativeEvent }) => offsets.push(nativeEvent.contentOffset.y),
          },
          ["top", "middle", "end"].map((id) =>
            createElement(Pressable, { key: id, nativeID: id, style: { height: 100 } }),
          ),
        ),
      );
      await settle(root);
    };
    const focus = async (id: string) => {
      input.observeFocus(id, true);
      await settle(root);
    };
    try {
      await render("first", true);
      const old = ref.current!;
      const listener = vi.fn();
      const release = observeScrollOffset(old, listener)!;
      // Dropping only the ref leaves the same view mounted, so its observers stay.
      await render("first", false);
      await focus("middle");
      expect(offsets.at(-1)).toBe(100);
      expect(listener).toHaveBeenLastCalledWith(100);
      await render("first", true);
      expect(ref.current).toBe(old);
      expect(readScrollViewExtents(old)).toEqual({ viewport: 100, content: 300 });

      await render("second", false);
      listener.mockClear();
      expect(readScrollViewExtents(old)).toBeUndefined();
      expect(observeScrollOffset(old, listener)).toBeUndefined();
      await focus("end");
      expect(offsets.at(-1)).toBe(200);
      expect(listener).not.toHaveBeenCalled();
      release();
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("ignores saved scroll commands after replacement and root disposal", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { text, viewport: { width: 400, height: 100 } });
    const ref = createRef<ScrollViewHandle>();
    const render = async (key: string) => {
      root.render(
        createElement(
          ScrollView,
          { key, ref, nativeID: "scroller", style: { width: 200, height: 100 } },
          createElement(View, { style: { width: 200, height: 400 } }),
        ),
      );
      await settle(root);
      return ref.current!;
    };
    const commands = (handle: ScrollViewHandle) => {
      const before = scene.operations.length;
      expect(handle.getScrollableNode()).toBeNull();
      handle.scrollTo(70);
      handle.scrollTo({ y: 100, animated: false });
      handle.scrollToEnd({ animated: true });
      handle.flashScrollIndicators();
      expect(scene.operations).toHaveLength(before);
      expect(warnings.count("RETIRED_VIEW")).toBe(1);
      expect(warnings.count("C05_SCROLL_OFFSET")).toBe(0);
    };
    let current: ScrollViewHandle;
    try {
      const old = await render("first");
      current = await render("second");
      expect(current).not.toBe(old);
      commands(old);
      current.scrollTo({ y: 50, animated: false });
      await settle(root);
    } finally {
      root.unmount();
    }
    commands(current);
  });

  it("reuses stable geometry and lays out content that shrinks during a scroll update", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { text, viewport: { width: 800, height: 100 } });
    const scroll = createRef<ScrollViewHandle>();
    const child = createRef<import("./nativeViewHandle").NativeViewHandle>();
    const sizes = vi.fn();
    const events = vi.fn();
    const solve = solveCounter();
    function Fixture() {
      const [height, setHeight] = useState(400);
      resize = setHeight;
      return createElement(
        ScrollView,
        {
          ref: scroll,
          nativeID: "viewport",
          style: { width: 200, height: 100, paddingTop: 2 },
          showsVerticalScrollIndicator: false,
          onContentSizeChange: sizes,
          onScroll: events,
        },
        createElement(View, { ref: child, style: { width: 200, height } }),
      );
    }
    let resize: (height: number) => void;
    try {
      root.render(createElement(Fixture));
      await settle(root);
      const window = [...scene.nodes.values()].find((node) => node.fields.id === "viewport")!;
      const assertPosition = (offset: number, height: number) => {
        const relative = vi.fn();
        const absolute = vi.fn();
        child.current!.measureInWindow(absolute);
        child.current!.measureLayout(scroll.current!, relative);
        expect(relative).toHaveBeenCalledWith(0, 2 - offset, 200, height);
        expect(absolute).toHaveBeenCalledWith(0, 2 - offset, 200, height);
        expect(window.fields.clippingRect).toEqual([0, 0, 200, 100]);
        expect(events).toHaveBeenLastCalledWith({
          nativeEvent: {
            contentOffset: { x: 0, y: offset },
            contentSize: { width: 200, height },
            layoutMeasurement: { width: 200, height: 100 },
          },
        });
      };
      solve.clear();
      scroll.current!.scrollTo({ y: 250, animated: false });
      await settle(root);
      expect(solve.calls).toBe(0);
      assertPosition(250, 400);

      root.runSync(() => {
        scroll.current!.scrollTo({ y: 275, animated: false });
        resize(180);
      });
      await settle(root);
      expect(solve.calls).toBe(1);
      expect(sizes.mock.calls).toEqual([
        [200, 400],
        [200, 180],
      ]);
      assertPosition(80, 180);
    } finally {
      root.unmount();
    }
  });
  it("preserves relative Yoga offsets when an ancestor aligns the scroll content baseline", async () => {
    const root = createNativeRoot(new RecordingSceneGraph(), {
      text,
      viewport: { width: 800, height: 500 },
    });
    const scroll = createRef<ScrollViewHandle>();
    const child = createRef<import("./nativeViewHandle").NativeViewHandle>();
    try {
      root.render(
        createElement(
          View,
          { style: { width: 800, height: 500, flexDirection: "row", alignItems: "baseline" } },
          createElement(Text, { style: { width: 80 } }, "Sibling"),
          createElement(
            ScrollView,
            {
              ref: scroll,
              style: { width: 300, height: 100 },
              showsVerticalScrollIndicator: false,
            },
            createElement(
              View,
              { ref: child, style: { width: 250, height: 200 } },
              createElement(Text, {}, "Baseline"),
            ),
          ),
        ),
      );
      await settle(root);
      scroll.current!.scrollTo({ y: 30 });
      await settle(root);
      const viewportPosition = vi.fn();
      const childPosition = vi.fn();
      scroll.current!.measureInWindow(viewportPosition);
      child.current!.measureInWindow(childPosition);
      expect(viewportPosition).toHaveBeenCalledWith(80, 30, 720, 100);
      expect(childPosition).toHaveBeenCalledWith(80, 0, 250, 200);
    } finally {
      root.unmount();
    }
  });
  it("updates the retained window through extraData with stable data/render functions and keeps native identity", async () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, { text, viewport: { width: 800, height: 100 } });
    const data = ["first", "second"];
    let selected = "first";
    const renderItem = ({ item }: { item: string }) =>
      createElement(
        View,
        { nativeID: `item-${item}`, style: { height: 20 } },
        createElement(Text, {}, `${item}:${item === selected}`),
      );
    const render = (clipped: boolean) =>
      root.render(
        createElement(FlatList<string>, {
          data,
          extraData: selected,
          renderItem,
          removeClippedSubviews: clipped,
          style: { width: 400, height: 100 },
        }),
      );
    try {
      render(false);
      await settle(root);
      const before = [...scene.nodes.values()].find((node) => node.fields.id === "item-first");
      selected = "second";
      render(true);
      await settle(root);
      const labels = [...scene.nodes.values()]
        .filter((node) => node.type === "label")
        .map((node) => node.fields.text);
      expect(labels).toContain("first:false");
      expect(labels).toContain("second:true");
      expect([...scene.nodes.values()].find((node) => node.fields.id === "item-first")).toBe(
        before,
      );
    } finally {
      root.unmount();
    }
    expect(scene.nodes.size).toBe(1);
    expect(scene.listenerCount).toBe(0);
  });
  it.each([true, false])(
    "includes separators across window changes and omits the trailing separator (declared=%s)",
    async (declared) => {
      const scene = new RecordingSceneGraph(),
        root = createNativeRoot(scene, { text, viewport: { width: 800, height: 60 } }),
        list = createRef<FlatListHandle>();
      const data = Array.from({ length: 1000 }, (_, index) => String(index));
      const Separator = () =>
        createElement(View, { nativeID: `separator-${useId()}`, style: { height: 5 } });
      try {
        root.render(
          createElement(FlatList<string>, {
            ref: list,
            data,
            renderItem: ({ item }) =>
              createElement(
                View,
                { nativeID: `row-${item}`, style: { height: 20 } },
                createElement(Text, {}, item),
              ),
            ItemSeparatorComponent: Separator,
            getItemLayout: declared
              ? (_data, index) => ({ length: 20, offset: 25 * index, index })
              : undefined,
            style: { width: 400, height: 60 },
            windowSize: 3,
            initialNumToRender: 4,
          }),
        );
        await settle(root);
        const atStart = scene.nodes.size;
        if (declared) list.current!.scrollToIndex({ index: 999, animated: false });
        else list.current!.scrollToEnd({ animated: false });
        await settle(root);
        const rows = [...scene.nodes.values()].filter((node) =>
          String(node.fields.id).startsWith("row-"),
        );
        const separators = [...scene.nodes.values()].filter((node) =>
          String(node.fields.id).startsWith("separator-"),
        );
        expect(
          rows.some((node) => node.fields.id === "row-999"),
          JSON.stringify(
            rows.map((node) => ({
              id: node.fields.id,
              translation: node.fields.translation,
              height: node.fields.height,
            })),
          ),
        ).toBe(true);
        expect(scene.nodes.size).toBeLessThan(atStart + 30);
        expect(separators.length).toBe(rows.length - 1);
        list.current!.scrollToOffset({ offset: 0, animated: false });
        await settle(root);
        expect([...scene.nodes.values()].some((node) => node.fields.id === "row-0")).toBe(true);
        expect([...scene.nodes.values()].some((node) => node.fields.id === "row-999")).toBe(false);
      } finally {
        root.unmount();
      }
      expect(scene.nodes.size).toBe(1);
      expect(scene.listenerCount).toBe(0);
    },
  );
  it("batches parent and child layouts, then delivers the child layout changed by the parent resize", async () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 600 },
      }),
      delivered: number[] = [];
    function Resizing() {
      const [width, setWidth] = useState(200);
      return createElement(
        View,
        {
          style: { width, height: 100 },
          onLayout: () => {
            if (width === 200) setWidth(300);
          },
        },
        createElement(View, {
          style: { height: 20 },
          onLayout: (event) =>
            delivered.push(
              (event as { nativeEvent: { layout: { width: number } } }).nativeEvent.layout.width,
            ),
        }),
      );
    }
    root.render(createElement(Resizing));
    await settle(root);
    // One publication delivers both callbacks in one React batch. The parent's
    // resize commits afterwards and the child then receives its new width.
    expect(delivered).toEqual([200, 300]);
    root.unmount();
  });
  it("queues scroll requests until measurements exist, clamps to real content, and measures translated children", async () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 100 },
      });
    const scroll = createRef<ScrollViewHandle>(),
      child = createRef<import("./nativeViewHandle").NativeViewHandle>(),
      events: unknown[] = [];
    root.render(
      createElement(
        ScrollView,
        {
          ref: scroll,
          style: { width: 200, height: 100 },
          showsVerticalScrollIndicator: false,
          showsHorizontalScrollIndicator: false,
          onScroll: (event) => events.push(event.nativeEvent.contentOffset.y),
        },
        createElement(View, { ref: child, style: { width: 200, height: 400 } }),
      ),
    );
    scroll.current!.scrollTo({ y: 250, animated: false });
    await settle(root);
    const positions: number[] = [];
    child.current!.measureInWindow((_x, y) => positions.push(y));
    expect(positions).toEqual([-250]);
    scroll.current!.scrollTo({ y: 999, animated: false });
    await settle(root);
    child.current!.measureInWindow((_x, y) => positions.push(y));
    expect(positions).toEqual([-250, -300]);
    expect(events).toContain(300);
    root.unmount();
    expect(scene.nodes.size).toBe(1);
  });
  it("keeps a thousand-item collection bounded, scrolls to its last item, and preserves stable visible keys", async () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 100 },
      });
    const list = createRef<FlatListHandle>();
    const items = Array.from({ length: 1000 }, (_, index) => ({
      id: String(index),
    }));
    const render = (data = items) =>
      root.render(
        createElement(FlatList<{ id: string }>, {
          ref: list,
          data,
          keyExtractor: (item) => item.id,
          renderItem: ({ item }) =>
            createElement(
              View,
              { nativeID: `row-${item.id}`, style: { height: 20 } },
              createElement(Text, {}, item.id),
            ),
          getItemLayout: (_data, index) => ({
            index,
            length: 20,
            offset: index * 20,
          }),
          style: { width: 400, height: 100 },
          windowSize: 3,
          initialNumToRender: 6,
          showsVerticalScrollIndicator: false,
        }),
      );
    render();
    await settle(root);
    expect(
      [...scene.nodes.values()].filter((node) => node.fields.id?.toString().startsWith("row-"))
        .length,
    ).toBeLessThan(30);
    list.current!.scrollToIndex({ index: 999, animated: false });
    await settle(root);
    expect([...scene.nodes.values()].some((node) => node.fields.id === "row-999")).toBe(true);
    expect(scene.nodes.size).toBeLessThan(100);
    const last = [...scene.nodes.values()].find((node) => node.fields.id === "row-999")!;
    render([...items, { id: "1000" }]);
    await settle(root);
    expect(scene.nodes.get(last.id)).toBe(last);
    list.current!.scrollToOffset({ offset: 9_999_999, animated: false });
    await settle(root);
    expect(scene.nodes.size).toBeLessThan(100);
    root.unmount();
    expect(scene.nodes.size).toBe(1);
    expect(scene.listenerCount).toBe(0);
  });
  it("retains a visible item's window position when the declared policy preserves prepended data", async () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 100 },
      }),
      list = createRef<FlatListHandle>();
    const original = Array.from({ length: 100 }, (_, index) => String(index));
    const render = (data: string[]) =>
      root.render(
        createElement(FlatList<string>, {
          ref: list,
          data,
          keyExtractor: (item) => item,
          renderItem: ({ item }) =>
            createElement(View, {
              nativeID: `item-${item}`,
              style: { height: 20 },
            }),
          getItemLayout: (_data, index) => ({ length: 20, offset: index * 20 }),
          style: { width: 200, height: 100 },
          maintainVisibleContentPosition: { minIndexForVisible: 0 },
          showsVerticalScrollIndicator: false,
        }),
      );
    render(original);
    await settle(root);
    list.current!.scrollToIndex({ index: 50, animated: false });
    await settle(root);
    const before = [...scene.nodes.values()].find((node) => node.fields.id === "item-50")!;
    const globalY = (id: number): number => {
      const node = scene.nodes.get(id)!;
      return (
        Number((node.fields.translation as number[] | undefined)?.[1] ?? 0) +
        (node.parent && node.parent.id ? globalY(node.parent.id) : 0)
      );
    };
    const position = globalY(before.id);
    render(["new-a", "new-b", ...original]);
    await settle(root);
    expect(scene.nodes.get(before.id)).toBe(before);
    expect(globalY(before.id)).toBe(position);
    root.unmount();
  });
});
