import { createElement, createRef } from "react";
import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Text, View } from "./primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import {
  FlashList,
  useMappingHelper,
  type FlashListRef,
  type ListRenderItemInfo,
} from "./shopifyFlashList";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

function mount() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { viewport: { width: 1920, height: 1080 }, text, input });
  const settle = async () => {
    for (let index = 0; index < 8; index++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await root.whenCommitted();
    }
  };
  const rows = () =>
    [...scene.nodes.values()]
      .map((node) => node.fields.text)
      .filter((value): value is string => typeof value === "string" && value.startsWith("Row "));
  return { root, input, settle, rows };
}

const warnings = developmentWarnings();

it("keeps load and subsequent FlashList commits live after lifecycle callback failures", async () => {
  const app = mount();
  const loads: number[] = [];
  let commits = 0;
  const render = (row: number) =>
    app.root.render(
      createElement(FlashList<number>, {
        data: [row],
        renderItem: ({ item }) => createElement(Text, {}, `Row ${item}`),
        onCommitLayoutEffect: () => {
          commits++;
          if (commits === 1) throw new Error("commit observer threw");
        },
        onLoad: async ({ elapsedTimeInMs }) => {
          loads.push(elapsedTimeInMs);
          throw new Error("load observer rejected");
        },
      }),
    );
  try {
    render(1);
    await app.settle();
    expect(app.rows()).toContain("Row 1");
    render(2);
    await app.settle();
    expect(app.rows()).toContain("Row 2");
    expect(commits).toBeGreaterThan(1);
    expect(loads).toHaveLength(1);
    expect(warnings.count("C03_FLASH_LIST_CALLBACK")).toBe(1);
  } finally {
    app.root.unmount();
    app.input.dispose();
  }
});

it("draws a FlashList through FlatList's window, with FlashList's renderItem and ref", async () => {
  const app = mount();
  const data = Array.from({ length: 500 }, (_, index) => ({ id: String(index) }));
  const targets = new Set<string>();
  const loads: number[] = [];
  const ref = createRef<FlashListRef<{ id: string }>>();
  try {
    app.root.render(
      createElement(
        View,
        { style: { width: 1920, height: 1080 } },
        createElement(FlashList<{ id: string }>, {
          ref,
          data,
          estimatedItemSize: 60,
          drawDistance: 500,
          getItemType: () => "row",
          keyExtractor: (item) => item.id,
          onLoad: ({ elapsedTimeInMs }) => loads.push(elapsedTimeInMs),
          renderItem: ({ item, target }: ListRenderItemInfo<{ id: string }>) => {
            targets.add(target);
            return createElement(
              View,
              { style: { height: 60 } },
              createElement(Text, {}, `Row ${item.id}`),
            );
          },
        }),
      ),
    );
    await app.settle();
    // A window around the first screen, not all 500 rows.
    expect(app.rows().length).toBeGreaterThan(10);
    expect(app.rows().length).toBeLessThan(120);
    expect(app.rows()[0]).toBe("Row 0");
    expect([...targets]).toEqual(["Cell"]);
    expect(loads).toHaveLength(1);
    // FlatList has measured only the first window; the adapter walks there.
    const scrolled = ref.current!.scrollToIndex({ index: 400, animated: false });
    await app.settle();
    await scrolled;
    await app.settle();
    expect(app.rows()).toContain("Row 400");
    ref.current!.scrollToTop({ animated: false });
    ref.current!.recordInteraction();
    ref.current!.prepareForLayoutAnimationRender();
    await app.settle();
    expect(app.rows()).toContain("Row 0");
    expect(useMappingHelper().getMappingKey("a", 3)).toBe("a");
  } finally {
    app.root.unmount();
    app.input.dispose();
  }
});

it("draws FlashList's masonry layout as a grid instead of throwing", async () => {
  const app = mount();
  try {
    let failure: unknown;
    try {
      app.root.render(
        createElement(FlashList<number>, {
          data: [1, 2],
          masonry: true,
          renderItem: () => null,
        }),
      );
      await app.settle();
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeUndefined();
  } finally {
    app.root.unmount();
    app.input.dispose();
  }
});
