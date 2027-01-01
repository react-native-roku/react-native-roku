import { createElement, createRef } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle } from "./flatList";
import { NativeInput } from "./NativeInput";
import { Pressable, View } from "./primitives";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) };
type Item = { id: string; enabled: boolean };
const items = Array.from({ length: 12 }, (_, i): Item => ({ id: "row-" + i, enabled: true }));
const layout = (height: number) => (_data: ArrayLike<Item> | null | undefined, index: number) => ({
  index,
  offset: height * index,
  length: height,
});
const key = (item: Item) => item.id;

async function settle(root: ReturnType<typeof createNativeRoot>) {
  for (let i = 0; i < 6; i++) {
    await root.whenCommitted();
    root.flush();
  }
}

it("uses current row height and item identity after replacing and reversing the data", async () => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    ref = createRef<FlatListHandle>();
  const root = createNativeRoot(scene, { input, viewport: { width: 200, height: 120 }, text });
  let observed = 0;
  const pressed: string[] = [];
  const find = (id: string) => [...scene.nodes.values()].find((node) => node.fields.id === id);
  async function render(data: readonly Item[], height: number, revision: string) {
    root.render(
      createElement(FlatList<Item>, {
        ref,
        data,
        keyExtractor: key,
        getItemLayout: layout(height),
        style: { width: 200, height: 80, flexGrow: 0 },
        initialNumToRender: 5,
        updateCellsBatchingPeriod: 60_000,
        renderItem({ item }) {
          return createElement(Pressable, {
            nativeID: item.id,
            disabled: !item.enabled,
            style: { height },
            onPress: () => pressed.push(item.id + ":" + revision),
          });
        },
        onScroll: (event) => {
          observed = event.nativeEvent.contentOffset.y;
        },
      }),
    );
    await settle(root);
  }
  try {
    await render(items, 20, "old");
    ref.current!.scrollToIndex({ index: 3, animated: false });
    await settle(root);
    expect(observed).toBe(60);
    const replacement = items
      .slice()
      .reverse()
      .map((item, index) => (index === 3 ? { id: "replaced", enabled: false } : { ...item }));
    await render(replacement, 28, "new");
    ref.current!.scrollToIndex({ index: 3, animated: false });
    await settle(root);
    expect(observed).toBe(84);
    expect(find("replaced")?.fields.focusable).toBe(false);
    const enabled = find(replacement[4].id);
    expect(enabled).toBeDefined();
    scene.emit(enabled!, "focusedChild", replacement[4].id);
    expect(input.dispatch({ key: "select", phase: "down" })).toBe(true);
    expect(input.dispatch({ key: "select", phase: "up" })).toBe(true);
    expect(pressed).toEqual([replacement[4].id + ":new"]);
  } finally {
    root.unmount();
    await root.whenCommitted();
    input.dispose();
    expect([scene.nodes.size, scene.listenerCount, input.targetCount]).toEqual([1, 0, 0]);
  }
});

it("revalidates the key extractor for replaced data and warns about a duplicate", async () => {
  const scene = new RecordingSceneGraph(),
    errors: Error[] = [],
    warnings: unknown[][] = [];
  const root = createNativeRoot(scene, {
    viewport: { width: 200, height: 120 },
    text,
    onError: (error) => errors.push(error),
  });
  const geom = layout(20);
  const warn = vi.spyOn(console, "warn").mockImplementation((...args) => warnings.push(args));
  const ids = () =>
    [...scene.nodes.values()]
      .map((node) => node.fields.id)
      .filter((id): id is string => typeof id === "string" && id.startsWith("row-"));
  function render(data: readonly Item[]) {
    root.render(
      createElement(FlatList<Item>, {
        data,
        keyExtractor: key,
        getItemLayout: geom,
        style: { height: 80, flexGrow: 0 },
        renderItem: ({ item, index }) =>
          createElement(View, { nativeID: item.id + "@" + index, style: { height: 20 } }),
      }),
    );
  }
  try {
    render(items);
    await settle(root);
    expect(warnings).toEqual([]);
    const repeated = [{ ...items[1] }, ...items];
    render(repeated);
    await settle(root);
    expect(errors).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0][0]).toBe("C05_LIST_KEY");
    expect(String(warnings[0][1])).toContain('"row-1"');
    // Both rows with the repeated key stay mounted in data order. Row 5 was
    // mounted before the prepend moved it to index 6, so it stays mounted.
    expect(ids().sort()).toEqual([
      "row-0@1",
      "row-1@0",
      "row-1@2",
      "row-2@3",
      "row-3@4",
      "row-4@5",
      "row-5@6",
    ]);
    render(repeated);
    await settle(root);
    render([...repeated]);
    await settle(root);
    expect(warnings).toHaveLength(1);
    render(items);
    await settle(root);
    // The mounted window still covers index 6 from the previous data.
    expect(ids().sort()).toEqual([
      "row-0@0",
      "row-1@1",
      "row-2@2",
      "row-3@3",
      "row-4@4",
      "row-5@5",
      "row-6@6",
    ]);
    expect(errors).toEqual([]);
  } finally {
    warn.mockRestore();
    root.unmount();
    await root.whenCommitted().catch(() => undefined);
    expect([scene.nodes.size, scene.listenerCount]).toEqual([1, 0]);
  }
});

it.each([false, true])(
  "keeps cells mounted when switching between declared and measured lengths (horizontal=%s)",
  async (horizontal) => {
    const scene = new RecordingSceneGraph(),
      ref = createRef<FlatListHandle>();
    const root = createNativeRoot(scene, { viewport: { width: 200, height: 120 }, text });
    let offset = 0;
    const find = () => [...scene.nodes.values()].find((n) => n.fields.id === items[2].id);
    const render = async (declared: boolean, length: number) => {
      root.render(
        createElement(FlatList<Item>, {
          ref,
          data: items,
          keyExtractor: key,
          horizontal,
          initialNumToRender: items.length,
          getItemLayout: declared ? layout(length) : undefined,
          style: { width: 80, height: 80, flexGrow: 0 },
          renderItem: ({ item }) =>
            createElement(View, {
              nativeID: item.id,
              collapsable: false,
              style: { width: length, height: length },
            }),
          onScroll: (e) => {
            offset = e.nativeEvent.contentOffset[horizontal ? "x" : "y"];
          },
        }),
      );
      await settle(root);
    };
    try {
      await render(true, 20);
      const node = find();
      expect(node).toBeDefined();
      await render(false, 25);
      expect(find()).toBe(node);
      ref.current!.scrollToIndex({ index: 2, animated: false });
      await settle(root);
      expect(offset).toBe(50);
      await render(true, 30);
      expect(find()).toBe(node);
      ref.current!.scrollToIndex({ index: 2, animated: false });
      await settle(root);
      expect(offset).toBe(60);
    } finally {
      root.unmount();
      await root.whenCommitted();
      expect(scene.listenerCount).toBe(0);
    }
  },
);
