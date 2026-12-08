import { createElement as h } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListProps } from "./flatList";
import { View } from "./primitives";

it("can mount the initial window before a distant sparse slot", async () => {
  const port = new RecordingSceneGraph();
  const errors: Error[] = [];
  const root = createNativeRoot(port, {
    viewport: { width: 320, height: 180 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (value) => value.length * 8 }) },
    onError(error) {
      errors.push(error);
    },
  });
  const data = Array.from({ length: 70 }, (_, index) => String(index));
  Reflect.deleteProperty(data, 35);
  const props: FlatListProps<string> = {
    data,
    style: { width: 200, height: 144, flexGrow: 0 },
    initialNumToRender: 4,
    windowSize: 2,
    keyExtractor: (item) => item,
    getItemLayout: (_data, index) => ({ index, offset: 36 * index, length: 36 }),
    renderItem: ({ item }) => h(View, { nativeID: "row-" + item, style: { height: 36 } }),
  };

  try {
    root.render(h(FlatList<string>, props));
    await root.whenCommitted();
    expect(errors).toEqual([]);
    const ids = [...port.nodes.values()].map(({ fields }) => fields.id);
    expect(ids).toContain("row-0");
    expect(ids).not.toContain("row-36");
  } finally {
    root.unmount();
    await root.whenCommitted();
  }
});
