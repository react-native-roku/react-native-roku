import { createElement, createRef } from "react";
import { expect, it } from "vitest";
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

it("revalidates the key extractor for replaced data and rejects a duplicate", async () => {
  const scene = new RecordingSceneGraph(),
    errors: Error[] = [];
  const root = createNativeRoot(scene, {
    viewport: { width: 200, height: 120 },
    text,
    onError: (error) => errors.push(error),
  });
  const geom = layout(20);
  function render(data: readonly Item[]) {
    root.render(
      createElement(FlatList<Item>, {
        data,
        keyExtractor: key,
        getItemLayout: geom,
        style: { height: 80, flexGrow: 0 },
        renderItem: ({ item }) => createElement(View, { nativeID: item.id, style: { height: 20 } }),
      }),
    );
  }
  try {
    render(items);
    await settle(root);
    expect(errors).toEqual([]);
    expect(() => render([{ ...items[1] }, ...items])).toThrow(/C05_LIST_KEY/);
    expect(errors.some((error) => "code" in error && error.code === "C05_LIST_KEY")).toBe(true);
  } finally {
    root.unmount();
    await root.whenCommitted().catch(() => undefined);
    expect([scene.nodes.size, scene.listenerCount]).toEqual([1, 0]);
  }
});
