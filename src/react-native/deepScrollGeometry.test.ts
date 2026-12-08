import { createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import * as flex from "../layout/flexLayout";
import { layoutText } from "../layout/textLayout";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Image } from "./image";
import { Pressable, ScrollViewLayer, Text, View } from "./primitives";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

afterEach(() => vi.restoreAllMocks());

it("matches a fresh Yoga solve while replacing, resizing, removing and reordering rows", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const viewport = { width: 640, height: 360 };
  const metrics = () => ({ lineHeight: 20, width: (value: string) => value.length * 7 });
  const text = {
    prepare() {},
    metrics,
    preparedFieldFont: () => scene.root,
    readRetainedFontLineHeight: () => 20,
  };
  const root = createNativeRoot(scene, { viewport, input, text });
  const visiblePaint = (node: RecordedSceneNode): unknown[] =>
    node.fields.visible === false
      ? []
      : [
          {
            type: node.type,
            id: String(node.fields.id ?? "").replace(/^_roku-r_\w+_$/, "auto-id"),
            text: node.fields.text,
            translation: node.fields.translation,
            width: node.fields.width,
            height: node.fields.height,
            clip: node.fields.clippingRect,
            children: node.children.flatMap(visiblePaint),
          },
        ];
  // Every persistent, incremental solve must equal a fresh tree built from the
  // same inputs.
  const persistentSolve = flex.FlexLayoutTree.prototype.layout;
  const observed: {
    expected: Map<flex.LayoutInput, flex.LayoutRect>;
    actual: Map<flex.LayoutInput, flex.LayoutRect>;
    created: number;
  }[] = [];
  vi.spyOn(flex.FlexLayoutTree.prototype, "layout").mockImplementation(function (
    this: flex.FlexLayoutTree,
    input,
    view,
    measure,
    options,
  ) {
    const nodes = flex.flexLayoutStatistics.nodes;
    const actual = persistentSolve.call(this, input, view, measure, options);
    const created = flex.flexLayoutStatistics.nodes - nodes;
    const fresh = new flex.FlexLayoutTree();
    let expected: Map<flex.LayoutInput, flex.LayoutRect>;
    try {
      expected = persistentSolve.call(fresh, input, view, (label, width) =>
        layoutText(label.text!, label.style, metrics(), width, 2),
      );
    } finally {
      fresh.dispose();
    }
    observed.push({ expected, actual, created });
    return actual;
  });

  let rows = [0, 1, 2, 3, 4, 5, 6];
  let width = 100;
  let scrollWidth = 590;
  let offset = 0;
  let orderBaseline = false;
  let hidden = false;
  let titleRevision = false;
  // Each row has 2 views, and each of its 4 cards has a Pressable, an Image and
  // a label: 14 Yoga nodes per newly mounted row.
  // Every render paints each view a little differently. Rows that were left as they are would
  // be kept, and the retained inputs of a kept row have no children to solve a fresh tree with.
  let tick = 0;
  const render = async (phase: string, createdRows: number, createdFrame = 0) => {
    observed.length = 0;
    const opacity = 1 - ++tick / 1000;
    const tree = h(
      View,
      { style: { width: scrollWidth, height: 250, overflow: "hidden" } },
      h(
        ScrollViewLayer,
        {
          scrollTranslation: [0, -offset],
          style: { flexDirection: "column", display: hidden ? "none" : "flex" },
        },
        ...rows.map((row) =>
          h(
            View,
            { key: row, nativeID: `row-${row}`, style: { opacity } },
            h(
              View,
              {
                style: {
                  flexDirection: "row",
                  opacity,
                  ...(orderBaseline && { alignItems: "baseline" }),
                },
              },
              ...[0, 1, 2, 3].map((column) =>
                h(
                  Pressable,
                  {
                    key: column,
                    nativeID: `card-${row}-${column}`,
                    style: {
                      width: row === 2 ? width : 100,
                      height: 85,
                      padding: 4,
                      marginRight: 4,
                      marginBottom: 3,
                      opacity,
                      backgroundColor: row % 2 ? "#1267aa" : "#233344",
                    },
                  },
                  h(Image, {
                    nativeID: `poster-${row}-${column}`,
                    source: { uri: "pkg:/images/cover.png" },
                    style: { width: 80, height: 25 },
                  }),
                  h(
                    Text,
                    {
                      nativeID: `label-${row}-${column}`,
                      numberOfLines: 2,
                      style: { fontSize: 20 },
                    },
                    row === 2 && titleRevision
                      ? "Updated title"
                      : `A long route title ${row}-${column}`,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    root.render(tree);
    await root.whenCommitted();
    if (planned) {
      const last = observed.at(-1)!;
      expect(last.actual, phase).toEqual(last.expected);
      expect(last.created, phase).toBe(createdRows * 14 + createdFrame);
    } else {
      const freshScene = new RecordingSceneGraph();
      const freshInput = new NativeInput();
      const freshRoot = createNativeRoot(freshScene, { viewport, text, input: freshInput });
      try {
        freshRoot.render(tree);
        await freshRoot.whenCommitted();
        expect(visiblePaint(scene.root), phase).toEqual(visiblePaint(freshScene.root));
      } finally {
        freshRoot.unmount();
        freshInput.dispose();
      }
    }
  };
  try {
    // The first solve also creates the scene, frame and scroll content nodes.
    await render("initial", 7, 3);
    rows = [1, 2, 3, 4, 5, 6, 7];
    offset = 88;
    await render("replace window", 1);
    rows = [2, 3, 4, 5, 6, 7, 8];
    width = 122;
    scrollWidth = 523;
    await render("resize content and cards", 1);
    rows = [2, 3, 5, 6, 7, 8];
    offset = 176;
    await render("remove row", 0);
    rows = [8, 3, 5, 2, 7, 6];
    await render("reorder rows", 0);
    rows = [9, 8, 3, 5, 2, 7, 6];
    titleRevision = true;
    await render("changed text in a retained row", 1);
    rows = [10, 8, 3, 5, 2, 7, 6];
    if (planned) viewport.width = 615;
    else scrollWidth = 499;
    await render("resize the visible scroll area", 1);
    rows = [11, 8, 3, 5, 2, 7, 6];
    orderBaseline = true;
    await render("baseline-aligned ancestor", 1);
    rows = [12, 8, 3, 5, 2, 7, 6];
    orderBaseline = false;
    hidden = true;
    await render("hide mounted rows", 1);
  } finally {
    root.unmount();
    input.dispose();
    expect(scene.nodes.size).toBe(1);
    expect(scene.listenerCount).toBe(0);
  }
});
