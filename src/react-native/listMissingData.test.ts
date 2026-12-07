import { createElement, Fragment, type ReactElement } from "react";
import { expect, it, vi } from "vitest";
import { Animated } from "../animation/legacyAnimated";
import Reanimated from "../animation/reanimated";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList } from "./flatList";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Text } from "./primitives";
import { SectionList } from "./sectionList";
import { VirtualizedList } from "./virtualizedList";

const label = (text: string) => createElement(Text, { nativeID: text.replace(" ", "-") }, text);
const props = {
  ListHeaderComponent: label("Header"),
  ListEmptyComponent: label("Empty"),
  ListFooterComponent: label("Footer"),
  renderItem: ({ item }: { item: string }) => label(item),
  style: { width: 240, height: 120 },
};
const data = Array.from({ length: 42 }, (_, index) => `Row ${index}`);

function fixture() {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 240, height: 120 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
    },
  });
  let host!: NativeHostContextValue;
  function Probe() {
    host = useNativeHost();
    return null;
  }
  return {
    root,
    top: (id: string) => host.placement(id)?.global.y,
    async render(element: ReactElement) {
      root.render(createElement(Fragment, null, createElement(Probe), element));
      for (let index = 0; index < 8; index++) {
        await root.whenCommitted();
        root.flush();
      }
      return [...scene.nodes.values()]
        .filter((node) => node.type === "label")
        .map((node) => node.fields.text)
        .sort();
    },
  };
}

it.each([
  ["FlatList", FlatList<string>, 1],
  ["FlatList grid", FlatList<string>, 3],
  ["Animated.FlatList", Animated.FlatList<string>, 1],
  ["Reanimated.FlatList", Reanimated.FlatList<string>, 1],
] as const)("%s renders its boundaries before data arrives", async (_name, List, numColumns) => {
  const { root, render, top } = fixture();
  const getItemLayout = vi.fn((items: unknown, index: number) => {
    expect(items).toBe(data);
    return { length: 20, offset: index * 20 };
  });
  const list = (items: readonly string[] | null | undefined) =>
    createElement(List, {
      ...props,
      data: items,
      numColumns,
      getItemLayout,
      initialScrollIndex: 1,
    });
  try {
    expect(await render(list(undefined))).toEqual(["Empty", "Footer", "Header"]);
    expect(await render(list(null))).toEqual(["Empty", "Footer", "Header"]);
    expect(top("Header")).toBeLessThan(top("Empty")!);
    expect(top("Empty")).toBeLessThan(top("Footer")!);
    expect(getItemLayout).not.toHaveBeenCalled();
    const populated = await render(list(data));
    expect(populated).toContain(`Row ${numColumns}`);
    expect(top(`Row-${numColumns}`)).toBe(0);
    expect(populated).not.toContain("Empty");
    expect(getItemLayout).toHaveBeenCalledWith(data, 1);
    expect(await render(list(undefined))).toEqual(["Empty", "Footer", "Header"]);
  } finally {
    root.unmount();
  }
});

it("SectionList renders its boundaries before sections arrive", async () => {
  const { root, render } = fixture();
  try {
    for (const sections of [undefined, null])
      expect(await render(createElement(SectionList<string>, { ...props, sections }))).toEqual([
        "Empty",
        "Footer",
        "Header",
      ]);
    const populated = await render(
      createElement(SectionList<string>, {
        ...props,
        sections: [{ data: ["Section row"] }],
      }),
    );
    expect(populated).toContain("Section row");
    expect(populated).not.toContain("Empty");
  } finally {
    root.unmount();
  }
});

it("VirtualizedList accepts a missing collection when its accessor returns zero", async () => {
  const { root, render } = fixture();
  const getItemCount = vi.fn((items: readonly string[] | null | undefined) => items?.length ?? 0);
  const list = (items: readonly string[] | null | undefined) =>
    createElement(VirtualizedList<string, readonly string[] | null | undefined>, {
      ...props,
      data: items,
      getItemCount,
      getItem: (collection, index) => collection![index],
    });
  try {
    expect(await render(list(undefined))).toEqual(["Empty", "Footer", "Header"]);
    expect(await render(list(null))).toEqual(["Empty", "Footer", "Header"]);
    expect(getItemCount).toHaveBeenCalledWith(undefined);
    expect(getItemCount).toHaveBeenCalledWith(null);
    expect(await render(list(["Virtual row"]))).toContain("Virtual row");
  } finally {
    root.unmount();
  }
});
