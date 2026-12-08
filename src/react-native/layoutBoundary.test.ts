import { createElement as h, useRef, useState } from "react";
import { expect, it } from "vitest";
import { flexLayoutScope, flexLayoutStatistics } from "../layout/flexLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";
import { ScrollView, type ScrollViewHandle } from "./scrollView";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

// The 24-card catalog from benchmarks/shelf, with the same geometry.
const columns = 8;
const viewport = { width: 1920, height: 1080 };
const titleFrame = { left: 64, top: 44, width: 1050, height: 55 };
const catalog = { left: 64, top: 180, width: 1080, height: 212, step: 112 };
const card = { width: 122, height: 92, label: 30 };
const title = (index: number) =>
  index % 3 === 0
    ? `Selected Card ${index + 1}`
    : `Selected Card ${index + 1} · ${"A feature-length selection with an extended catalog description. ".repeat(3).trim()}`;

function Catalog() {
  const [active, setActive] = useState(0);
  const scroll = useRef<ScrollViewHandle>(null);
  return h(
    View,
    { style: viewport },
    h(
      View,
      { style: { position: "absolute", ...titleFrame } },
      h(
        Text,
        { nativeID: "selection", style: { width: titleFrame.width, fontSize: 30, color: "#fff" } },
        title(active),
      ),
    ),
    h(
      ScrollView,
      {
        ref: scroll,
        nativeID: "catalog-window",
        style: {
          position: "absolute",
          left: catalog.left,
          top: catalog.top,
          width: catalog.width,
          height: catalog.height,
        },
        contentContainerStyle: { width: catalog.width, height: 3 * catalog.step },
      },
      h(
        View,
        { style: { width: catalog.width, height: 3 * catalog.step } },
        ...Array.from({ length: 24 }, (_, index) =>
          h(
            Pressable,
            {
              key: index,
              nativeID: `card-${index}`,
              onFocus: () => {
                setActive(index);
                scroll.current?.scrollTo({ y: Math.floor(index / columns) > 1 ? 20 : 0 });
              },
              style: ({ focused }: { focused: boolean }) => ({
                position: "absolute",
                left: (index % columns) * 135,
                top: Math.floor(index / columns) * catalog.step,
                width: card.width,
                height: card.height,
                backgroundColor: focused ? "#87CEFA" : "#1C2A38",
              }),
            },
            h(
              Text,
              { style: { width: card.width, height: card.label, fontSize: 20, color: "#fff" } },
              `Card ${index + 1}`,
            ),
          ),
        ),
      ),
    ),
  );
}

/** Both ways a commit reaches Yoga: an in-place update, or a complete pass. */
it.each([
  ["updates the tree in place", true],
  ["lays the whole tree out again", false],
])("lays out only the title box when focus moves in the catalog and %s", async (_, stableFont) => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport,
    input,
    text: {
      prepare() {},
      metrics: (style) => ({
        lineHeight: 20,
        width: (value: string) => value.length * Number(style.fontSize ?? 20) * 0.52,
      }),
      ...(stableFont
        ? { preparedFieldFont: () => scene.root, readRetainedFontLineHeight: () => 20 }
        : {}),
    },
    onError(error) {
      throw error;
    },
  });
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id)!;
  try {
    root.render(h(Catalog));
    await root.whenCommitted();
    scene.emit(node("card-0"), "focusedChild", "card-0");
    await root.whenCommitted();
    const records = flexLayoutScope.scopeRecords;
    flexLayoutScope.scopeRecords = 0;
    // The scene root, the screen, the title box and title, the scroll window with
    // its content, and 24 cards with their labels.
    if (planned) expect(records).toBeGreaterThanOrEqual(56);
    const retainedCard = node("card-23");
    const cardGeometry = () =>
      ["width", "height", "translation"].map((field) => retainedCard.fields[field]);
    const retainedGeometry = cardGeometry();
    for (const to of [1, 2, 10, 11, 3, 4, 12, 20, 21, 13, 5, 6, 0, 8, 16, 17, 18, 10, 2, 1]) {
      const statistics = { ...flexLayoutStatistics };
      const scope = { ...flexLayoutScope };
      scene.emit(node(`card-${to}`), "focusedChild", `card-${to}`);
      await root.whenCommitted();
      expect(String(node("selection").fields.text)).toContain(`Card ${to + 1}`);
      expect(node("card-23")).toBe(retainedCard);
      expect(cardGeometry()).toEqual(retainedGeometry);
      // The new title is the only text Yoga measures. It sits in a fixed-size
      // absolute box, so the calculation starts at that box and covers the box
      // and its title instead of all 56 nodes.
      if (planned) expect(flexLayoutStatistics.solves - statistics.solves).toBe(1);
      if (planned) expect(flexLayoutStatistics.measures - statistics.measures).toBe(1);
      if (planned) expect(flexLayoutScope.boundarySolves - scope.boundarySolves).toBe(1);
      if (planned) expect(flexLayoutScope.scopeRecords - scope.scopeRecords).toBe(2);
    }
    expect(String(node("selection").fields.text)).toContain("Card 2");
    // A complete native refresh lays everything out from the root again.
    const incremental = scene.snapshot();
    root.refreshNative();
    await root.whenCommitted();
    expect(scene.snapshot()).toEqual(incremental);
  } finally {
    root.unmount();
    input.dispose();
  }
});
