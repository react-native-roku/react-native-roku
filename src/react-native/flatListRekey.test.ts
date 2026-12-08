import { createElement, createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle } from "./flatList";
import { Text, View } from "./primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { NativeViewHandle } from "./nativeViewHandle";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (text: string) => text.length * 8 }),
};

describe("rendering a list again under a new key", () => {
  it("has applied the initial index and the row's ref when whenCommitted resolves", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      strictMode: true,
      viewport: { width: 400, height: 40 },
      text,
    });
    const list = createRef<FlatListHandle>();
    const target = createRef<NativeViewHandle>();
    const data = Array.from({ length: 1000 }, (_, index) => String(index));
    const rows = () =>
      [...scene.nodes.values()].filter((node) =>
        String(node.fields.id).startsWith("collection-row-"),
      );
    const render = (period: number, key = "batch", initialScrollIndex = 0) =>
      root.render(
        createElement(FlatList<string>, {
          key,
          ref: list,
          data,
          keyExtractor: (item) => item,
          renderItem: ({ item }) =>
            createElement(View, {
              ref: item === "500" ? target : undefined,
              nativeID: `collection-row-${item}`,
              style: { height: 20 },
            }),
          getItemLayout: (_data, index) => ({ index, offset: index * 20, length: 20 }),
          initialScrollIndex,
          initialNumToRender: 2,
          windowSize: 7,
          maxToRenderPerBatch: 2,
          updateCellsBatchingPeriod: period,
          showsVerticalScrollIndicator: false,
          style: { width: 400, height: 40 },
        }),
      );
    try {
      render(60000);
      await root.whenCommitted();
      expect(rows()).toHaveLength(2);
      render(1);
      const deadline = Date.now() + 3000;
      while (rows().length !== 9 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        await root.whenCommitted();
      }
      expect(rows()).toHaveLength(9);
      render(60000, "initial", 500);
      await root.whenCommitted();
      const positions: number[] = [];
      target.current?.measureInWindow((_x, y) => positions.push(y));
      expect(positions).toEqual([0]);
    } finally {
      root.unmount();
    }
  });

  it("does not wait forever for a call made from another call's callback", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { viewport: { width: 400, height: 40 }, text });
    try {
      root.render(createElement(View, { nativeID: "a", style: { height: 20 } }));
      const order: string[] = [];
      const outer = root.whenCommitted().then(() => {
        order.push("outer");
        return root.whenCommitted().then(() => order.push("inner"));
      });
      await root.whenCommitted();
      await outer;
      expect(order).toEqual(["outer", "inner"]);
    } finally {
      root.unmount();
    }
  });

  it("still writes nothing for a render whose values have not changed", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { viewport: { width: 400, height: 40 }, text });
    const tree = () =>
      createElement(View, { nativeID: "a", style: { height: 20 }, onLayout: () => undefined });
    try {
      root.render(tree());
      await root.whenCommitted();
      const written = scene.operations.length;
      root.render(tree());
      await root.whenCommitted();
      expect(scene.operations.length).toBe(written);
    } finally {
      root.unmount();
    }
  });

  it("reports a failed commit to a call made after a render that changed nothing", async () => {
    if (process.env.RNR_TEST_ENGINE === "direct") {
      const scene = new RecordingSceneGraph();
      const root = createNativeRoot(scene, { viewport: { width: 400, height: 40 }, text });
      const render = (label: string) =>
        root.render(createElement(Text, { nativeID: "title" }, label));
      const write = scene.set.bind(scene);
      const set = vi.spyOn(scene, "set").mockImplementation((node, key, value) => {
        if (key === "text" && value === "Failed") throw Error("native label refused");
        write(node, key, value);
      });
      try {
        render("Previous");
        await root.whenCommitted();
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            render("Failed");
          } catch (error) {
            expect(error).toMatchObject({ message: "native label refused" });
          }
        }
        await expect(root.whenCommitted()).rejects.toThrow("native label refused");
        expect(
          [...scene.nodes.values()].find((node) => node.fields.id === "title")?.fields.text,
        ).toBe("Previous");
      } finally {
        set.mockRestore();
        root.unmount();
      }
      return;
    }
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 400, height: 40 },
      text: {
        prepare: () => Promise.reject(new Error("font failed")),
        metrics: text.metrics,
      },
    });
    const tree = () => createElement(Text, {}, "Unmeasurable");
    root.render(tree());
    root.render(tree());
    await expect(root.whenCommitted()).rejects.toThrow("font failed");
    expect(() => root.unmount()).toThrow("font failed");
  });
});
