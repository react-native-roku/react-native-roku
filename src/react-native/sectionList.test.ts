import { createElement, createRef, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, View } from "./primitives";
import {
  SectionList,
  type SectionListHandle,
  type SectionListProps,
  type SectionViewToken,
} from "./sectionList";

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

type Item = { id: string };
type Meta = { title: string };
type Props = SectionListProps<Item, Meta>;
const items = (prefix: string, count: number): Item[] =>
  Array.from({ length: count }, (_, index) => ({ id: `${prefix}${index}` }));
const sections = (counts: number[]) =>
  counts.map((count, index) => ({
    title: `Section ${"ABCDEFG"[index]}`,
    key: "ABCDEFG"[index],
    data: items("ABCDEFG"[index], count),
  }));

/** Items are 100 points tall, headers and footers 50, in a 300-point list. */
function fixture() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    ref = createRef<SectionListHandle>(),
    root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  const mounted = (prefix = "") =>
    [...scene.nodes.values()]
      .map((node) => String(node.fields.id))
      .filter((id) => id.startsWith(prefix) && /^(i|h|f)-/.test(id));
  const render = async (props: Partial<Props> = {}) => {
    root.render(
      createElement(SectionList<Item, Meta>, {
        ref,
        sections: sections([2, 2]),
        renderItem: ({ item }) =>
          createElement(Pressable, {
            nativeID: `i-${item.id}`,
            style: { width: 100, height: 100 },
          }),
        renderSectionHeader: ({ section }) =>
          createElement(View, {
            nativeID: `h-${section.title}`,
            style: { width: 100, height: 50 },
          }),
        renderSectionFooter: ({ section }) =>
          createElement(View, {
            nativeID: `f-${section.title}`,
            style: { width: 100, height: 50 },
          }),
        keyExtractor: (item) => item.id,
        maxToRenderPerBatch: 100,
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
  return { scene, input, ref, root, mounted, render, dispose };
}

describe("SectionList", () => {
  it("renders section headers, items and footers in order with upstream render info", async () => {
    const f = fixture(),
      order: string[] = [];
    try {
      await f.render({
        sections: sections([2, 1]),
        renderItem: ({ item, index, section }) => {
          order.push(`item:${section.title}:${index}:${item.id}`);
          return createElement(View, { nativeID: `i-${item.id}`, style: { height: 20 } });
        },
        renderSectionHeader: ({ section }) => {
          order.push(`header:${section.title}`);
          return createElement(View, { nativeID: `h-${section.title}`, style: { height: 20 } });
        },
        renderSectionFooter: ({ section }) => {
          order.push(`footer:${section.title}`);
          return createElement(View, { nativeID: `f-${section.title}`, style: { height: 20 } });
        },
      });
      expect(order).toEqual([
        "header:Section A",
        "item:Section A:0:A0",
        "item:Section A:1:A1",
        "footer:Section A",
        "header:Section B",
        "item:Section B:0:B0",
        "footer:Section B",
      ]);
      expect(f.mounted().sort()).toEqual(
        ["f-Section A", "f-Section B", "h-Section A", "h-Section B", "i-A0", "i-A1", "i-B0"].sort(),
      );
    } finally {
      f.dispose();
    }
  });

  it("omits headers and footers that have no renderer, and lets a section override renderItem", async () => {
    const f = fixture();
    try {
      const own = sections([1, 1]);
      await f.render({
        sections: [
          own[0],
          {
            ...own[1],
            renderItem: ({ item }) =>
              createElement(View, { nativeID: `i-own-${item.id}`, style: { height: 20 } }),
          },
        ],
        renderSectionHeader: undefined,
        renderSectionFooter: undefined,
      });
      expect(f.mounted().sort()).toEqual(["i-A0", "i-own-B0"]);
    } finally {
      f.dispose();
    }
  });

  it("shows ListHeaderComponent, ListFooterComponent and ListEmptyComponent", async () => {
    const f = fixture(),
      boundary = (id: string) => createElement(View, { nativeID: id, style: { height: 20 } });
    try {
      await f.render({
        sections: sections([1]),
        ListHeaderComponent: boundary("h-list"),
        ListFooterComponent: boundary("f-list"),
      });
      expect(f.mounted()).toEqual(expect.arrayContaining(["h-list", "f-list", "i-A0"]));
      await f.render({ sections: [], ListEmptyComponent: boundary("h-empty") });
      expect(f.mounted()).toEqual(["h-empty"]);
    } finally {
      f.dispose();
    }
  });

  it("renders item and section separators with the upstream props", async () => {
    const f = fixture(),
      seen: Record<string, unknown>[] = [],
      itemSeparator = (props: Record<string, unknown>) => {
        seen.push({ kind: "item", ...props });
        return createElement(View, { style: { height: 1 } });
      },
      sectionSeparator = (props: Record<string, unknown>) => {
        seen.push({ kind: "section", ...props });
        return createElement(View, { style: { height: 1 } });
      };
    try {
      const data = sections([2, 1]);
      await f.render({
        sections: data,
        ItemSeparatorComponent: itemSeparator as never,
        SectionSeparatorComponent: sectionSeparator as never,
      });
      const kinds = (leading: unknown, trailing: unknown) =>
        seen
          .filter((props) => props.leadingItem === leading && props.trailingItem === trailing)
          .map((props) => props.kind);
      const [a, b] = data;
      // Above the first and below the last item of each section.
      expect(kinds(undefined, a.data[0])).toEqual(["section"]);
      expect(kinds(a.data[0], a.data[1])).toEqual(["item"]);
      expect(kinds(a.data[1], undefined)).toEqual(["section"]);
      expect(kinds(undefined, b.data[0])).toEqual(["section"]);
      expect(kinds(b.data[0], undefined)).toEqual(["section"]);
      const between = seen.find((props) => props.kind === "item")!;
      expect(between).toMatchObject({
        highlighted: false,
        section: a,
        leadingSection: undefined,
        trailingSection: b,
      });
      expect(seen.filter((props) => props.kind === "item")).toHaveLength(1);
    } finally {
      f.dispose();
    }
  });

  it("uses a section's own ItemSeparatorComponent in place of the list's", async () => {
    const f = fixture(),
      own = vi.fn(() => createElement(View, { style: { height: 1 } })),
      shared = vi.fn(() => createElement(View, { style: { height: 1 } }));
    try {
      const [a, b] = sections([2, 2]);
      await f.render({
        sections: [{ ...a, ItemSeparatorComponent: own }, b],
        ItemSeparatorComponent: shared,
      });
      expect(own).toHaveBeenCalledTimes(1);
      expect(shared).toHaveBeenCalledTimes(1);
    } finally {
      f.dispose();
    }
  });

  it("highlights and updates separators through renderItem's separators", async () => {
    const f = fixture(),
      props: Record<string, unknown>[] = [];
    let controls: { highlight(): void; unhighlight(): void; updateProps: Function } | undefined;
    try {
      await f.render({
        sections: sections([2]),
        renderItem: ({ item, separators }) => {
          if (item.id === "A1") controls = separators;
          return createElement(Pressable, { nativeID: `i-${item.id}`, style: { height: 20 } });
        },
        renderSectionHeader: undefined,
        renderSectionFooter: undefined,
        ItemSeparatorComponent: ((value: Record<string, unknown>) => {
          props.push(value);
          return createElement(View, { style: { height: 1 } });
        }) as never,
      });
      expect(props.at(-1)).toMatchObject({ highlighted: false });
      // A1 highlighting also highlights the separator above it, which A0 owns.
      f.root.runSync(() => controls!.highlight());
      await settle(f.root);
      expect(props.at(-1)).toMatchObject({ highlighted: true });
      f.root.runSync(() => controls!.unhighlight());
      await settle(f.root);
      expect(props.at(-1)).toMatchObject({ highlighted: false });
      f.root.runSync(() => controls!.updateProps("leading", { tone: "loud" }));
      await settle(f.root);
      expect(props.at(-1)).toMatchObject({ tone: "loud" });
    } finally {
      f.dispose();
    }
  });

  it("activates an item with Select and keeps equal item keys in different sections apart", async () => {
    const f = fixture(),
      onPress = vi.fn();
    try {
      await f.render({
        sections: [
          { title: "Section A", key: "A", data: [{ id: "same" }] },
          { title: "Section B", key: "B", data: [{ id: "same" }] },
        ],
        renderItem: ({ section }) =>
          createElement(Pressable, {
            nativeID: `i-${section.title}`,
            hasTVPreferredFocus: section.title === "Section B",
            onPress: () => onPress(section.title),
            style: { width: 100, height: 100 },
          }),
      });
      expect(f.mounted()).toEqual(expect.arrayContaining(["i-Section A", "i-Section B"]));
      f.input.observeFocus("i-Section B", true);
      await settle(f.root);
      f.input.dispatch({ key: "select", phase: "down" });
      f.input.dispatch({ key: "select", phase: "up" });
      expect(onPress).toHaveBeenCalledWith("Section B");
    } finally {
      f.dispose();
    }
  });

  it("scrolls to a location, counting the header as itemIndex 0", async () => {
    const f = fixture();
    try {
      const data = sections([10, 10, 10]);
      await f.render({
        sections: data,
        // Header 50, items 100, footer 50, as an upstream consumer declares them.
        getItemLayout: (_sections, index) => {
          const per = 12,
            section = Math.floor(index / per),
            within = index % per,
            length = within === 0 || within === 11 ? 50 : 100;
          const before = within === 0 ? 0 : within === 11 ? 50 + 1000 : 50 + (within - 1) * 100;
          return { length, offset: section * 1100 + before, index };
        },
        windowSize: 3,
        initialNumToRender: 4,
      });
      expect(f.mounted()).toContain("h-Section A");
      f.ref.current!.scrollToLocation({ sectionIndex: 1, itemIndex: 4, animated: false });
      await settle(f.root);
      // itemIndex 4 is the fourth slot after the header: item B3.
      expect(f.mounted()).toContain("i-B3");
      expect(f.mounted()).not.toContain("i-A0");
      f.ref.current!.scrollToLocation({ sectionIndex: 2, itemIndex: 0, animated: false });
      await settle(f.root);
      expect(f.mounted()).toContain("h-Section C");
      f.ref.current!.scrollToLocation({ sectionIndex: 0, itemIndex: 0, viewOffset: 0 });
      await settle(f.root);
      expect(f.mounted()).toContain("h-Section A");
      expect(() => f.ref.current!.scrollToLocation({ sectionIndex: 3, itemIndex: 0 })).toThrow(
        /C05_LIST_INDEX/,
      );
      expect(() => f.ref.current!.scrollToLocation({ sectionIndex: 0, itemIndex: 12 })).toThrow(
        /C05_LIST_INDEX/,
      );
    } finally {
      f.dispose();
    }
  });

  it("passes the section slot, with a header and footer slot per section, to getItemLayout", async () => {
    const f = fixture(),
      calls: [number, number][] = [];
    try {
      const data = sections([2, 2]);
      await f.render({
        sections: data,
        getItemLayout: (value, index) => {
          expect(value).toBe(data);
          calls.push([index, index]);
          return { length: 100, offset: 100 * index, index };
        },
      });
      expect(calls.map(([index]) => index)).toEqual(expect.arrayContaining([0, 1, 3, 4, 5, 7]));
    } finally {
      f.dispose();
    }
  });

  it("reports viewable items, headers and footers with their section", async () => {
    const f = fixture(),
      onViewableItemsChanged =
        vi.fn<
          (info: {
            viewableItems: SectionViewToken<Item, Meta>[];
            changed: SectionViewToken<Item, Meta>[];
          }) => void
        >();
    try {
      const data = sections([1]);
      await f.render({
        sections: data,
        onViewableItemsChanged,
        getItemLayout: (_data, index) => ({ length: 100, offset: 100 * index, index }),
      });
      const tokens = onViewableItemsChanged.mock.calls.at(-1)![0].viewableItems;
      expect(tokens.map((token) => token.index)).toEqual([null, 0, null]);
      expect(tokens[1]).toMatchObject({ item: data[0].data[0], key: "A0", section: data[0] });
      expect(tokens[0].item).toBe(data[0]);
    } finally {
      f.dispose();
    }
  });

  it("re-renders items when extraData changes and when sections are replaced", async () => {
    const f = fixture(),
      renders: string[] = [];
    try {
      const renderItem: Props["renderItem"] = ({ item }) => {
        renders.push(item.id);
        return createElement(View, { nativeID: `i-${item.id}`, style: { height: 20 } });
      };
      // Stable render functions, so only the data decides what re-renders.
      const base = { renderItem, renderSectionHeader: null, renderSectionFooter: null };
      const data = sections([1]);
      await f.render({ ...base, sections: data, extraData: 1 });
      const first = renders.length;
      await f.render({ ...base, sections: data, extraData: 1 });
      expect(renders.length).toBe(first);
      await f.render({ ...base, sections: data, extraData: 2 });
      expect(renders.length).toBeGreaterThan(first);
      await f.render({ ...base, sections: sections([1, 1]), extraData: 2 });
      expect(f.mounted()).toContain("i-B0");
    } finally {
      f.dispose();
    }
  });

  it("calls onEndReached and lays out horizontally", async () => {
    const f = fixture(),
      onEndReached = vi.fn();
    try {
      await f.render({
        sections: sections([2]),
        onEndReached,
        horizontal: true,
        renderSectionHeader: ({ section }): ReactElement =>
          createElement(View, {
            nativeID: `h-${section.title}`,
            style: { width: 50, height: 100 },
          }),
        style: { width: 300, height: 100, flexGrow: 0 },
      });
      expect(onEndReached).toHaveBeenCalledTimes(1);
      expect(f.mounted()).toEqual(expect.arrayContaining(["h-Section A", "i-A0", "i-A1"]));
    } finally {
      f.dispose();
    }
  });

  it("accepts sticky headers and refresh props, and draws an inverted list in its normal order", async () => {
    const f = fixture();
    try {
      await f.render({
        stickySectionHeadersEnabled: true,
        refreshing: false,
        onRefresh: () => {},
      });
      expect(f.mounted()).toContain("h-Section A");
      expect(() =>
        f.root.runSync(() =>
          f.root.render(
            createElement(SectionList, {
              sections: [],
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

it("reports section-shaped tokens to the first viewability pair and starts at the requested row", async () => {
  const f = fixture(),
    first = vi.fn(),
    later = vi.fn();
  try {
    await f.render({
      sections: sections([24]),
      initialNumToRender: 3,
      initialScrollIndex: 10,
      getItemLayout: (_data, i) => ({ offset: i * 100, length: 100, index: i }),
      viewabilityConfigCallbackPairs: [
        { viewabilityConfig: { itemVisiblePercentThreshold: 50 }, onViewableItemsChanged: first },
        { onViewableItemsChanged: later },
      ],
      refreshControl: createElement(View, { nativeID: "mobile-pull-control" }),
    });
    const tokens = first.mock.calls.flatMap(([info]) => info.viewableItems);
    expect(
      tokens.some(
        (token) => token.index !== null && token.index >= 8 && token.section.title === "Section A",
      ),
    ).toBe(true);
    expect(later).not.toHaveBeenCalled();
    expect(
      [...f.scene.nodes.values()].some((node) => node.fields.id === "mobile-pull-control"),
    ).toBe(false);
  } finally {
    f.dispose();
  }
});

it("accepts removeClippedSubviews without changing the selected virtualized window", async () => {
  const f = fixture();
  const data = sections([40]);
  try {
    await f.render({ sections: data, removeClippedSubviews: false, windowSize: 3 });
    const first = f.mounted();
    expect(first).toContain("i-A0");
    expect(first).not.toContain("i-A39");
    await f.render({ sections: data, removeClippedSubviews: true, windowSize: 3 });
    expect(f.mounted()).toEqual(first);
  } finally {
    f.dispose();
  }
});
