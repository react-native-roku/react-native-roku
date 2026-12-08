import { createElement, createRef, type ElementType } from "react";
import { describe, expect, it } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, View } from "./primitives";
import { ScrollView, type ScrollEvent, type ScrollViewHandle } from "./scrollView";
import { FlatList } from "./flatList";
import { VirtualizedList } from "./virtualizedList";
import { TVTextScrollView } from "./tvTextScrollView";
import { SectionList } from "./sectionList";
import type { NativeFocusEvent } from "./focusEvents";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { developmentWarnings } from "../host/degrade.fixture";

const warnings = developmentWarnings();
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 6; index++) {
    await root.whenCommitted();
    root.flush();
  }
};

async function withRoot(
  test: (root: ReturnType<typeof createNativeRoot>, input: NativeInput) => Promise<void>,
) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  try {
    await test(root, input);
  } finally {
    root.unmount();
    input.dispose();
  }
  expect(scene.nodes.size).toBe(1);
}

/** Six 100-point cards in a 300-point scroll viewport. */
function row(
  options: {
    horizontal?: boolean;
    scrollEnabled?: boolean;
    onFocus?: (event: NativeFocusEvent, id: string) => void;
    onScrollFocus?: (event: NativeFocusEvent) => void;
    onScrollFocusCapture?: (event: NativeFocusEvent) => void;
    offsets: number[];
    ref?: React.Ref<ScrollViewHandle>;
  } = { offsets: [] },
) {
  const horizontal = options.horizontal ?? true;
  return createElement(
    ScrollView,
    {
      ref: options.ref,
      horizontal,
      scrollEnabled: options.scrollEnabled,
      onFocus: options.onScrollFocus,
      onFocusCapture: options.onScrollFocusCapture,
      style: horizontal
        ? { width: 300, height: 100, flexGrow: 0 }
        : { width: 100, height: 300, flexGrow: 0 },
      onScroll: (event: ScrollEvent) =>
        options.offsets.push(event.nativeEvent.contentOffset[horizontal ? "x" : "y"]),
    },
    ...Array.from({ length: 6 }, (_, index) =>
      createElement(Pressable, {
        key: index,
        nativeID: `card-${index}`,
        style: { width: 100, height: 100 },
        onFocus: (event: NativeFocusEvent) => options.onFocus?.(event, `card-${index}`),
      }),
    ),
  );
}

const last = (values: number[]) => values.at(-1) ?? 0;

describe("scrolling focused descendants into view", () => {
  it("reveals the focused card through throwing and rejecting ScrollView focus callbacks", () =>
    withRoot(async (root, input) => {
      const offsets: number[] = [];
      const failure = new Error("scroll focus observer failed");
      root.render(
        row({
          offsets,
          onScrollFocusCapture(event) {
            if (event.target.nativeID === "card-3") return Promise.reject(failure);
          },
          onScrollFocus(event) {
            if (event.target.nativeID === "card-3") throw failure;
            if (event.target.nativeID === "card-4") event.preventDefault();
          },
        }),
      );
      await settle(root);
      input.observeFocus("card-3", true);
      await settle(root);
      expect(last(offsets)).toBe(100);
      input.observeFocus("card-4", true);
      await settle(root);
      expect(last(offsets)).toBe(100);
      input.observeFocus("card-5", true);
      await settle(root);
      expect(last(offsets)).toBe(300);
      expect(warnings.count("C05_SCROLL_CALLBACK")).toBe(1);
    }));

  it("moves a horizontal list just far enough to show the focused card, in both directions", () =>
    withRoot(async (root, input) => {
      const offsets: number[] = [];
      root.render(row({ offsets }));
      await settle(root);
      input.observeFocus("card-1", true);
      await settle(root);
      expect(last(offsets)).toBe(0);
      input.observeFocus("card-3", true);
      await settle(root);
      expect(last(offsets)).toBe(100);
      input.observeFocus("card-5", true);
      await settle(root);
      expect(last(offsets)).toBe(300);
      input.observeFocus("card-2", true);
      await settle(root);
      expect(last(offsets)).toBe(200);
    }));

  it("moves a vertical list the same way", () =>
    withRoot(async (root, input) => {
      const offsets: number[] = [];
      root.render(row({ horizontal: false, offsets }));
      await settle(root);
      input.observeFocus("card-4", true);
      await settle(root);
      expect(last(offsets)).toBe(200);
      input.observeFocus("card-0", true);
      await settle(root);
      expect(last(offsets)).toBe(0);
    }));

  it("leaves the offset to a handler that scrolls itself or prevents the default", () =>
    withRoot(async (root, input) => {
      const offsets: number[] = [],
        scroll = createRef<ScrollViewHandle>();
      root.render(
        row({
          offsets,
          ref: scroll,
          onFocus(event, id) {
            // Leaves card 4 (400 to 500) out of view on purpose.
            if (id === "card-4") scroll.current!.scrollTo({ x: 50, animated: false });
            if (id === "card-5") event.preventDefault();
          },
        }),
      );
      await settle(root);
      input.observeFocus("card-4", true);
      await settle(root);
      expect(last(offsets)).toBe(50);
      input.observeFocus("card-5", true);
      await settle(root);
      expect(last(offsets)).toBe(50);
    }));

  it("does not move a list whose scrolling is disabled", () =>
    withRoot(async (root, input) => {
      const offsets: number[] = [];
      root.render(row({ offsets, scrollEnabled: false }));
      await settle(root);
      input.observeFocus("card-5", true);
      await settle(root);
      expect(last(offsets)).toBe(0);
    }));

  it("scrolls a vertical page and the horizontal row inside it for one focus move", () =>
    withRoot(async (root, input) => {
      const page: number[] = [],
        shelf: number[] = [];
      root.render(
        createElement(
          ScrollView,
          {
            style: { width: 300, height: 200, flexGrow: 0 },
            onScroll: (event: ScrollEvent) => page.push(event.nativeEvent.contentOffset.y),
          },
          createElement(View, { style: { height: 400 } }),
          row({ offsets: shelf }),
        ),
      );
      await settle(root);
      input.observeFocus("card-4", true);
      await settle(root);
      expect(last(shelf)).toBe(200);
      expect(last(page)).toBe(300);
    }));

  it.each([ScrollView, FlatList, SectionList, VirtualizedList, TVTextScrollView])(
    "passes standard snap offsets and insets through $displayName to its content layer",
    (component) =>
      withRoot(async (root, input) => {
        const offsets: number[] = [],
          data = [0, 1, 2, 3, 4, 5];
        const item = (index: number) =>
          createElement(Pressable, {
            key: index,
            nativeID: `card-${index}`,
            style: { width: 100, height: 100 },
          });
        const plain = component === ScrollView || component === TVTextScrollView;
        root.render(
          createElement(component as ElementType, {
            horizontal: true,
            style: { width: 300, height: 100, flexGrow: 0 },
            contentInset: { left: 20 },
            snapToAlignment: "center",
            snapToInterval: 100,
            snapToOffsets: [0, 75, 175, 275],
            onScroll: (event: ScrollEvent) => offsets.push(event.nativeEvent.contentOffset.x),
            ...(plain
              ? { children: data.map(item) }
              : {
                  ...(component === SectionList ? { sections: [{ data }] } : { data }),
                  ...(component === VirtualizedList
                    ? {
                        getItem: (rows: number[], i: number) => rows[i],
                        getItemCount: (rows: number[]) => rows.length,
                      }
                    : {}),
                  renderItem: ({ item: index }: { item: number }) => item(index),
                  keyExtractor: String,
                }),
          }),
        );
        await settle(root);
        input.observeFocus("card-3", true);
        await settle(root);
        expect(last(offsets)).toBe(175);
      }),
  );

  it.each(
    [FlatList, VirtualizedList, SectionList].flatMap((component) =>
      [true, false].map((scrollEnabled) => ({ component, scrollEnabled })),
    ),
  )(
    "applies scrollEnabled=$scrollEnabled to the visible rows in $component.displayName",
    ({ component, scrollEnabled }) =>
      withRoot(async (root, input) => {
        const offsets: number[] = [];
        const data = Array.from({ length: 12 }, (_, index) => ({ id: `item-${index}` }));
        root.render(
          createElement(component as ElementType, {
            horizontal: true,
            scrollEnabled,
            style: { width: 300, height: 100 },
            ...(component === SectionList ? { sections: [{ data }] } : { data }),
            ...(component === VirtualizedList
              ? {
                  getItem: (rows: typeof data, index: number) => rows[index],
                  getItemCount: (rows: typeof data) => rows.length,
                }
              : {}),
            keyExtractor: (item: { id: string }) => item.id,
            onScroll: (event: ScrollEvent) => offsets.push(event.nativeEvent.contentOffset.x),
            renderItem: ({ item }: { item: { id: string } }) =>
              createElement(Pressable, { nativeID: item.id, style: { width: 100, height: 100 } }),
          }),
        );
        await settle(root);
        for (const index of [1, 2, 3, 4]) {
          input.observeFocus(`item-${index}`, true);
          await settle(root);
        }
        expect(last(offsets) ?? 0).toBe(scrollEnabled ? 200 : 0);
      }),
  );
});
