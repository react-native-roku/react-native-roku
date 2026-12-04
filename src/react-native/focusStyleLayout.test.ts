import { createElement as h, createRef, useState } from "react";
import { expect, it } from "vitest";
import { flexLayoutStatistics } from "../layout/flexLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import type { NativeViewHandle } from "./nativeViewHandle";
import { Pressable, Text, View } from "./primitives";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

const work = () => ({ ...flexLayoutStatistics });
const since = (before: ReturnType<typeof work>) =>
  Object.fromEntries(
    Object.entries(flexLayoutStatistics).map(([key, value]) => [
      key,
      value - before[key as keyof typeof before],
    ]),
  );

function fixture(stableFont = false) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 1280, height: 720 },
    input,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
      ...(stableFont
        ? { preparedFieldFont: () => scene.root, readRetainedFontLineHeight: () => 20 }
        : {}),
    },
  });
  return {
    scene,
    root,
    node: (id: string) => [...scene.nodes.values()].find((node) => node.fields.id === id)!,
    dispose() {
      root.unmount();
      input.dispose();
      expect(scene.nodes.size).toBe(1);
    },
  };
}

function Shelf({ focusStyle }: { focusStyle: (selected: boolean) => object }) {
  const [selected, select] = useState(0);
  shelf.select = select;
  return h(
    View,
    { style: { flexDirection: "row", padding: 20 } },
    ...Array.from({ length: 8 }, (_, index) =>
      h(
        Pressable,
        {
          key: index,
          nativeID: `card-${index}`,
          style: { width: 120, height: 90, marginRight: 10, ...focusStyle(index === selected) },
        },
        h(Text, { nativeID: `title-${index}`, style: { fontSize: 16 } }, `Title ${index}`),
      ),
    ),
  );
}
const shelf: { select?: (index: number) => void } = {};

it("moves TV focus with border color and scale without any Yoga work", async () => {
  const f = fixture();
  const focusStyle = (selected: boolean) => ({
    borderWidth: 3,
    borderColor: selected ? "#ffffff" : "#303040",
    backgroundColor: "#202030",
    transform: [{ scale: selected ? 1.1 : 1 }],
  });
  try {
    f.root.render(h(Shelf, { focusStyle }));
    await f.root.whenCommitted();
    const title = f.node("title-1").fields;
    const before = work();
    f.root.runSync(() => shelf.select!(1));
    await f.root.whenCommitted();
    if (planned)
      expect(since(before)).toEqual({ solves: 0, measures: 0, styleWrites: 0, nodes: 0 });
    expect(f.node("card-1").fields.scale).toEqual([1.1, 1.1]);
    expect(f.node("card-0").fields.scale).toEqual([1, 1]);
    const colors = (id: string) =>
      f
        .node(id)
        .children.filter((node) => node.type === "rectangle")
        .map((node) => node.fields.color);
    expect(colors("card-1").filter((color) => color === "0xFFFFFFFF")).toHaveLength(4);
    expect(colors("card-0").filter((color) => color === "0x303040FF")).toHaveLength(4);
    expect(f.node("title-1").fields).toEqual(title);
  } finally {
    f.dispose();
  }
});

it("moves TV focus over retained placements when fonts are ready", async () => {
  const f = fixture(true);
  const focusStyle = (selected: boolean) => ({
    borderWidth: 3,
    borderColor: selected ? "#ffffff" : "#303040",
    backgroundColor: "#202030",
    transform: [{ scale: selected ? 1.1 : 1 }],
  });
  try {
    f.root.render(h(Shelf, { focusStyle }));
    await f.root.whenCommitted();
    f.root.runSync(() => shelf.select!(2));
    await f.root.whenCommitted();
    const incremental = f.scene.snapshot();
    expect(f.node("card-2").fields.scale).toEqual([1.1, 1.1]);
    expect(
      f
        .node("card-2")
        .children.filter((node) => node.type === "rectangle" && node.fields.color === "0xFFFFFFFF"),
    ).toHaveLength(4);
    f.root.refreshNative();
    await f.root.whenCommitted();
    expect(f.scene.snapshot()).toEqual(incremental);
  } finally {
    f.dispose();
  }
});

it("lays out again when a focus style changes the border width", async () => {
  const f = fixture();
  const focusStyle = (selected: boolean) => ({
    borderWidth: selected ? 6 : 2,
    borderColor: "#ffffff",
  });
  try {
    f.root.render(h(Shelf, { focusStyle }));
    await f.root.whenCommitted();
    expect(f.node("title-1").fields.translation).toEqual([2, 2]);
    const before = work();
    f.root.runSync(() => shelf.select!(1));
    await f.root.whenCommitted();
    // Two cards change their border width; their titles move with the border.
    if (planned) expect(since(before)).toMatchObject({ solves: 1, styleWrites: 2, nodes: 0 });
    expect(f.node("title-1").fields.translation).toEqual([6, 6]);
    expect(f.node("title-0").fields.translation).toEqual([2, 2]);
  } finally {
    f.dispose();
  }
});

it("keeps descendants' window bounds current when a retained card scales", async () => {
  const f = fixture(true);
  const title = createRef<NativeViewHandle>();
  const render = (scale: number) =>
    f.root.render(
      h(
        View,
        { style: { padding: 20 } },
        h(
          Pressable,
          {
            nativeID: "card",
            style: {
              width: 200,
              height: 100,
              backgroundColor: "#202030",
              transform: [{ scale }],
            },
          },
          h(Text, { ref: title, nativeID: "title", style: { width: 100, height: 20 } }, "Title"),
        ),
      ),
    );
  const bounds = () => {
    const result: number[][] = [];
    title.current!.measureInWindow((...values) => result.push(values));
    return result[0];
  };
  try {
    render(1);
    await f.root.whenCommitted();
    expect(bounds()).toEqual([20, 20, 100, 20]);
    const before = work();
    render(2);
    await f.root.whenCommitted();
    if (planned)
      expect(since(before)).toEqual({ solves: 0, measures: 0, styleWrites: 0, nodes: 0 });
    const scaled = bounds();
    // The card scales around its center, so the title's window box doubles.
    expect(scaled[2]).toBe(200);
    expect(scaled[3]).toBe(40);
    const incremental = f.scene.snapshot();
    f.root.refreshNative();
    await f.root.whenCommitted();
    expect(f.scene.snapshot()).toEqual(incremental);
    expect(bounds()).toEqual(scaled);
  } finally {
    f.dispose();
  }
});
