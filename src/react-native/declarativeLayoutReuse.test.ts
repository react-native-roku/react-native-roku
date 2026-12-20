import {
  createElement as h,
  createRef,
  startTransition,
  Suspense,
  useEffect,
  useState,
} from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TextRasterCache } from "../graphics/TextRasterCache";
import { resetDegradedForTests } from "../host/degrade";
import { flexLayoutStatistics } from "../layout/flexLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { markPressableElement, markPressableStyle } from "./compilerPressable";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Image } from "./image";
import { Pressable, ScrollViewLayer, Text, View } from "./primitives";
import type { NativeViewHandle } from "./nativeViewHandle";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";

const planned = process.env.RNR_TEST_ENGINE !== "direct";

/** Counts Yoga calculations that had pending layout changes. */
function solveCounter() {
  let start = flexLayoutStatistics.solves;
  return {
    get calls() {
      return flexLayoutStatistics.solves - start;
    },
    clear() {
      start = flexLayoutStatistics.solves;
    },
  };
}

afterEach(() => vi.restoreAllMocks());
const metrics = () => ({ lineHeight: 20, width: (value: string) => value.length * 7 });
function fixture(stableFont = false) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    input,
    text: {
      prepare() {},
      metrics,
      ...(stableFont
        ? { preparedFieldFont: () => scene.root, readRetainedFontLineHeight: () => 20 }
        : {}),
    },
  });
  return {
    scene,
    input,
    root,
    node: (id: string) => [...scene.nodes.values()].find((node) => node.fields.id === id)!,
    dispose() {
      root.unmount();
      input.dispose();
      expect(scene.nodes.size).toBe(1);
      expect(scene.listenerCount).toBe(0);
      expect(input.targetCount).toBe(0);
    },
  };
}

it("reuses layout for declarative opacity while committing effects and replacement handlers", async () => {
  const f = fixture(),
    ref = createRef<NativeViewHandle>(),
    effects: number[] = [],
    pressed: number[] = [];
  function App({ opacity, revision }: { opacity: number; revision: number }) {
    useEffect(() => {
      effects.push(revision);
    }, [revision]);
    return h(
      Pressable,
      {
        ref,
        nativeID: "target",
        onPress: () => pressed.push(revision),
        style: { width: 100, height: 40, opacity },
      },
      h(Text, null, "Unchanged layout"),
    );
  }
  try {
    f.root.render(h(App, { opacity: 1, revision: 0 }));
    await f.root.whenCommitted();
    const calculate = solveCounter(),
      before = f.scene.operations.length;
    f.root.render(h(App, { opacity: 0.4, revision: 1 }));
    await f.root.whenCommitted();
    if (planned) expect(calculate.calls).toBe(0);
    if (planned)
      expect(
        f.scene.operations.slice(before).filter((operation) => operation.operation === "set"),
      ).toEqual([{ operation: "set", node: f.node("target").id, field: "opacity", value: 0.4 }]);
    expect(f.node("target").fields.opacity).toBe(0.4);
    expect(effects).toEqual([0, 1]);
    ref.current!.focus();
    f.scene.emit(f.node("target"), "focusedChild", "target");
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    expect(pressed).toEqual([1]);
    const writes = f.scene.operations.length;
    f.root.render(h(App, { opacity: 0.4, revision: 2 }));
    await f.root.whenCommitted();
    if (planned) expect(calculate.calls).toBe(0);
    if (planned)
      expect(
        f.scene.operations.slice(writes).filter((operation) => operation.operation === "set"),
      ).toEqual([]);
    expect(f.node("target").fields.opacity).toBe(0.4);
    expect(effects).toEqual([0, 1, 2]);
  } finally {
    f.dispose();
  }
});

it("delivers only changed rich-scene layouts to the latest live observers", async () => {
  vi.stubGlobal("__DEV__", true);
  resetDegradedForTests();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const layoutWarningCount = () =>
    warn.mock.calls.filter(([code]) => code === "C03_LAYOUT_CALLBACK").length;
  const f = fixture();
  const measured: Array<{ revision: number; width: number; height: number }> = [];
  const rejected = vi.fn(() => Promise.reject(new Error("rejected layout")));
  const thrown = vi.fn(() => {
    throw new Error("thrown layout");
  });
  type Layout = { width: number; height: number };
  type Scenario = readonly [width: number, value: string, lines: number, child: boolean];
  const long = "one two three four five six";
  const render = (revision: number, [width, value, lines, child]: Scenario, key = "parent") =>
    f.root.render(
      h(
        View,
        {
          key,
          nativeID: "parent",
          style: { width },
          onLayout: (event: unknown) => {
            const { width, height } = (event as { nativeEvent: { layout: Layout } }).nativeEvent
              .layout;
            measured.push({ revision, width, height });
          },
        },
        h(View, { style: { position: "absolute", width, height: 5 }, onLayout: thrown }),
        h(View, { style: { position: "absolute", width, height: 5 }, onLayout: rejected }),
        h(Text, { nativeID: "label", numberOfLines: lines }, value),
        child && h(View, { nativeID: "new", style: { height: 10 } }),
      ),
    );
  try {
    render(1, [100, "first", 0, false]);
    await f.root.whenCommitted();
    const calculate = solveCounter();
    for (const [index, scenario] of (
      [
        [120, "first", 0, false],
        [120, long, 0, false],
        [120, long, 1, false],
        [120, long, 1, true],
      ] as const
    ).entries()) {
      calculate.clear();
      render(index + 2, scenario);
      await f.root.whenCommitted();
      if (planned) expect(calculate.calls).toBe(1);
    }
    expect(f.node("new")).toBeDefined();
    expect(measured).toEqual([
      { revision: 1, width: 100, height: 20 },
      { revision: 2, width: 120, height: 20 },
      { revision: 3, width: 120, height: 40 },
      { revision: 4, width: 120, height: 20 },
      { revision: 5, width: 120, height: 30 },
    ]);
    expect(thrown).toHaveBeenCalledTimes(2);
    expect(rejected).toHaveBeenCalledTimes(2);
    expect(layoutWarningCount()).toBe(1);

    // Replacing callbacks at the same geometry does not deliver another event.
    render(6, [120, long, 1, true]);
    await f.root.whenCommitted();
    expect(measured).toHaveLength(5);

    // Superseded callbacks and retired handles do not get pending measurements.
    render(7, [130, long, 1, true]);
    render(8, [140, long, 1, true]);
    await f.root.whenCommitted();
    expect(measured.slice(5)).toEqual([{ revision: 8, width: 140, height: 30 }]);
    render(9, [150, long, 1, true]);
    f.root.render(null);
    await f.root.whenCommitted();
    expect(measured).toHaveLength(6);

    // A new handle sharing the native ID and geometry gets its own first event.
    render(10, [140, long, 1, true], "replacement");
    await f.root.whenCommitted();
    expect(measured.slice(6)).toEqual([{ revision: 10, width: 140, height: 30 }]);
    expect(layoutWarningCount()).toBe(1);
  } finally {
    vi.unstubAllGlobals();
    f.dispose();
  }
});

/** Counts Yoga nodes created since the counter was made or cleared. */
function nodeCounter() {
  let start = flexLayoutStatistics.nodes;
  return {
    get created() {
      return flexLayoutStatistics.nodes - start;
    },
    clear() {
      start = flexLayoutStatistics.nodes;
    },
  };
}

it("retains inline layout and remeasures a nested font change without new Yoga nodes", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const face = (advance: number) => ({
    units: 14,
    ascent: 16,
    descent: -4,
    gap: 0,
    missing: advance,
    ascii: String.fromCharCode(advance).repeat(128),
    ranges: [],
  });
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    input,
    packagedFontMetrics: { regular: face(7), medium: face(7), wide: face(10) },
    text: {
      prepare() {},
      metrics: (style) => ({
        lineHeight: 20,
        width: (value) => value.length * (style.fontFamily === "wide" ? 10 : 7),
      }),
      fontAsset: (style) => `fixture:/${String(style.fontFamily)}.ttf`,
    },
  });
  const render = async (opacity: number, fontFamily: string) => {
    root.render(
      h(
        View,
        { style: { opacity } },
        h(
          Text,
          {
            nativeID: "mixed",
            numberOfLines: 1,
            style: { alignSelf: "flex-start", fontFamily: "regular" },
          },
          h(Text, { style: { fontFamily } }, "AA"),
          "B",
        ),
      ),
    );
    await root.whenCommitted();
    return [...scene.nodes.values()].find((node) => node.fields.id === "mixed")!;
  };
  try {
    const first = await render(1, "medium");
    const originalWidth = Number(first.fields.width);
    expect(originalWidth).toBeGreaterThanOrEqual(21);
    // Planned pads the measured width by one spare pixel per run.
    if (planned) expect(originalWidth).toBe(21 + 2);
    const nodes = nodeCounter(),
      calculate = solveCounter();

    const unchanged = await render(0.8, "medium");
    expect(unchanged.fields.width).toBe(originalWidth);
    if (planned) expect(calculate.calls).toBe(0);

    const widened = await render(0.8, "wide");
    expect(Number(widened.fields.width)).toBeGreaterThanOrEqual(27);
    expect(Number(widened.fields.width)).toBeGreaterThan(originalWidth);
    if (planned) expect(widened.fields.width).toBe(27 + 2);
    expect(widened.fields.drawingStyles).toMatchObject({ s0: { fontUri: "fixture:/wide.ttf" } });
    if (planned) expect(nodes.created).toBe(0);
  } finally {
    root.unmount();
    await root.whenCommitted();
    input.dispose();
  }
  expect(scene.nodes.size).toBe(1);
  expect(scene.listenerCount).toBe(0);
});

it("reuses plain raster label layout for opacity changes and remeasures new text", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics },
    textRaster: new TextRasterCache({
      mask: async (spec) => new Uint8Array(spec.width * spec.height).fill(255),
      write: async (name) => `fixture:/${name}`,
      delete: async () => {},
      dispose() {},
    }),
  });
  const node = (id: string) => [...scene.nodes.values()].find((item) => item.fields.id === id)!;
  const render = async (opacity: number, title: string) => {
    root.render(
      h(
        View,
        { nativeID: "wrapper", style: { opacity } },
        h(Text, { nativeID: "caption", style: { letterSpacing: 1 } }, title),
      ),
    );
    await root.whenCommitted();
  };
  const bitmapUri = () => {
    const fields = node("caption")?.fields;
    return planned ? fields?.uri : (fields?.rnrBitmap as { uri: string } | undefined)?.uri;
  };
  try {
    await render(1, "Caption");
    await vi.waitFor(() => expect(bitmapUri()).toBeDefined());
    const initialImage = bitmapUri();
    const calculate = solveCounter();

    await render(0.6, "Caption");
    if (planned) expect(calculate.calls).toBe(0);
    expect(node("wrapper").fields.opacity).toBe(0.6);
    expect(bitmapUri()).toBe(initialImage);

    await render(0.6, "A different caption");
    if (planned) expect(calculate.calls).toBe(1);
    await vi.waitFor(() => {
      expect(bitmapUri()).toBeDefined();
      expect(bitmapUri()).not.toBe(initialImage);
    });
  } finally {
    root.unmount();
    await root.whenCommitted();
  }
  expect(scene.nodes.size).toBe(1);
});

it("updates a progress width and measured label without new Yoga nodes", async () => {
  const f = fixture(),
    progress = createRef<NativeViewHandle>();
  const render = async (width: `${number}%` | undefined, time: string) => {
    f.root.render(
      h(
        View,
        { style: { width: 200 } },
        h(View, { ref: progress, style: { width, height: 3 } }),
        h(Text, { nativeID: "time", style: { alignSelf: "flex-start" } }, time),
      ),
    );
    await f.root.whenCommitted();
  };
  const width = () => {
    const measurements: number[] = [];
    progress.current!.measureInWindow((_x, _y, width) => measurements.push(width));
    return measurements[0];
  };
  try {
    await render("20%", "0:07");
    expect(width()).toBe(40);
    const nodes = nodeCounter();
    await render("75%", "10:07");
    expect(width()).toBe(150);
    expect(f.node("time").fields.width).toBe(35);
    expect(f.node("time").fields.text).toBe("10:07");
    await render(undefined, "1:00");
    expect(width()).toBe(200);
    expect(f.node("time").fields.width).toBe(28);
    if (planned) expect(nodes.created).toBe(0);
  } finally {
    f.dispose();
  }
});

it("keeps unaffected Yoga nodes when an overlay changes its children and frame", async () => {
  const f = fixture(),
    anchor = createRef<NativeViewHandle>();
  const render = async (badgeCount: number, top: number) => {
    const library = Array.from({ length: 30 }, (_, index) =>
      h(Text, { key: index }, `Library ${index}`),
    );
    const badges = Array.from({ length: badgeCount }, (_, index) =>
      h(View, {
        key: index,
        ref: index === 0 ? anchor : null,
        style: { width: 20, height: 10 },
      }),
    );
    f.root.render(
      h(
        View,
        null,
        h(View, null, library),
        h(
          View,
          { style: { position: "absolute", top, left: 22, flexDirection: "row", gap: 5 } },
          badges,
        ),
      ),
    );
    await f.root.whenCommitted();
  };
  const box = () => {
    const values: number[][] = [];
    anchor.current!.measureInWindow((...coordinates) => values.push(coordinates));
    return values[0];
  };
  try {
    await render(2, 18);
    expect(box()).toEqual([22, 18, 20, 10]);
    const nodes = nodeCounter();
    await render(8, 34);
    expect(box()).toEqual([22, 34, 20, 10]);
    // Only the six new badges need Yoga nodes.
    if (planned) expect(nodes.created).toBe(6);
    await render(1, 12);
    expect(box()).toEqual([22, 12, 20, 10]);
    if (planned) expect(nodes.created).toBe(6);
  } finally {
    f.dispose();
  }
});

it("moves measured bounds with a mutated view transform without a Yoga solve", async () => {
  const f = fixture(),
    ref = createRef<NativeViewHandle>();
  const transform = [{ translateX: 0 }];
  const measurements: number[][] = [];
  const render = () =>
    f.root.render(h(View, { ref, nativeID: "target", style: { height: 30, transform } }));
  try {
    render();
    await f.root.whenCommitted();
    ref.current!.measureInWindow((...values) => measurements.push(values));
    const calculate = solveCounter();
    transform[0].translateX = 17;
    render();
    await f.root.whenCommitted();
    if (planned) expect(calculate.calls).toBe(0);
    expect(f.node("target").fields.translation).toEqual([17, 0]);
    ref.current!.measureInWindow((...values) => measurements.push(values));
    expect(measurements).toEqual([
      [0, 0, 640, 30],
      [17, 0, 640, 30],
    ]);
  } finally {
    f.dispose();
  }
});

it("recalculates keyed structural reordering while retaining the same native nodes", async () => {
  const f = fixture();
  const render = async (reversed: boolean) => {
    f.root.render(
      h(
        View,
        { style: { flexDirection: "row" } },
        ...(reversed ? ["second", "first"] : ["first", "second"]).map((id) =>
          h(View, {
            key: id,
            nativeID: id,
            style: { width: id === "first" ? 20 : 30, height: 10 },
          }),
        ),
      ),
    );
    await f.root.whenCommitted();
  };
  try {
    await render(false);
    const first = f.node("first"),
      second = f.node("second");
    expect(first.fields.translation).toEqual([0, 0]);
    expect(second.fields.translation).toEqual([20, 0]);
    const calculate = solveCounter();
    await render(true);
    if (planned) expect(calculate.calls).toBe(1);
    expect(f.node("first")).toBe(first);
    expect(f.node("second")).toBe(second);
    expect(first.fields.translation).toEqual([30, 0]);
    expect(second.fields.translation).toEqual([0, 0]);
  } finally {
    f.dispose();
  }
});

it("retains portal geometry and imperative/declarative opacity precedence with current measurements", async () => {
  const f = fixture(),
    ref = createRef<NativeViewHandle>(),
    portal = createRef<NativeViewHandle>();
  const render = async (opacity: number) => {
    f.root.render(
      h(
        View,
        { ref, nativeID: "target", style: { width: 100, height: 40, opacity } },
        f.root.portal(
          h(View, {
            ref: portal,
            nativeID: "portal",
            style: { position: "absolute", left: 25, top: 10, width: 50, height: 20, opacity },
          }),
          "portal",
        ),
      ),
    );
    await f.root.whenCommitted();
  };
  try {
    await render(1);
    ref.current!.setNativeProps({ style: { opacity: 0.2 } });
    const calculate = solveCounter();
    await render(1);
    expect(f.node("target").fields.opacity).toBe(0.2);
    await render(0.7);
    expect(f.node("target").fields.opacity).toBe(0.7);
    expect(f.node("portal").fields.opacity).toBe(0.7);
    if (planned) expect(calculate.calls).toBe(0);
    const measurements: number[][] = [];
    portal.current!.measureInWindow((...values) => measurements.push(values));
    expect(measurements).toEqual([[25, 10, 50, 20]]);
  } finally {
    f.dispose();
  }
});

it("waits for asynchronous font work and forces explicit native refresh even with equal props", async () => {
  const scene = new RecordingSceneGraph();
  let pending: Promise<void> | undefined,
    complete!: () => void,
    glyph = 7;
  const widths: number[] = [];
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text: {
      prepare: () => pending,
      metrics: () => ({ lineHeight: 20, width: (value) => value.length * glyph }),
    },
  });
  const render = (opacity: number) =>
    root.render(
      h(
        Text,
        {
          nativeID: "label",
          style: { opacity, alignSelf: "flex-start" },
          onLayout: (event: unknown) => {
            const sample = event as { nativeEvent: { layout: { width: number } } };
            widths.push(sample.nativeEvent.layout.width);
          },
        },
        "abcd",
      ),
    );
  const node = () => [...scene.nodes.values()].find((node) => node.fields.id === "label")!;
  try {
    render(1);
    await root.whenCommitted();
    const calculate = solveCounter();
    pending = new Promise<void>((resolve) => {
      complete = resolve;
    });
    render(0.5);
    if (planned) {
      expect(node().fields.opacity).toBe(1);
      expect(calculate.calls).toBe(0);
    }
    glyph = 10;
    complete();
    await root.whenCommitted();
    if (planned) expect(calculate.calls).toBe(1);
    expect(node().fields.opacity).toBe(0.5);
    if (planned) expect(widths.at(-1)).toBe(40);
    pending = undefined;
    render(0.7);
    await root.whenCommitted();
    calculate.clear();
    glyph = 12;
    root.refreshNative();
    await root.whenCommitted();
    if (planned) expect(calculate.calls).toBe(1);
    expect(widths.at(-1)).toBe(48);
    const before = scene.operations.length;
    root.unmount();
    await root.whenCommitted();
    expect(scene.nodes.size).toBe(1);
    expect(scene.operations.length).toBeGreaterThan(before);
    expect(scene.listenerCount).toBe(0);
  } finally {
    root.unmount();
  }
});

it("ignores nonfinite dimensions without hiding in-place nested style changes", async () => {
  const f = fixture();
  const transform = [{ scale: 1 }];
  const render = (width: number | null) =>
    f.root.render(
      h(
        View,
        { style: { flexDirection: "row" } },
        h(View, { nativeID: "target", style: { width: width as number, height: 30, transform } }),
        h(View, { nativeID: "neighbor", style: { width: 10, height: 30 } }),
      ),
    );
  try {
    render(null);
    await f.root.whenCommitted();
    const calculate = solveCounter();
    const unsetTranslation = f.node("neighbor").fields.translation;
    expect(f.node("target").fields.scale).toEqual([1, 1]);
    transform[0].scale = 2;
    render(null);
    await f.root.whenCommitted();
    // Transforms never affect layout, but the in-place change still reaches the node.
    if (planned) expect(calculate.calls).toBe(0);
    expect(f.node("target").fields.scale).toEqual([2, 2]);
    render(42);
    await f.root.whenCommitted();
    expect(f.node("neighbor").fields.translation).toEqual([42, 0]);
    render(NaN);
    await f.root.whenCommitted();
    expect(f.node("neighbor").fields.translation).toEqual(unsetTranslation);
    render(17);
    await f.root.whenCommitted();
    expect(f.node("neighbor").fields.translation).toEqual([17, 0]);
  } finally {
    f.dispose();
  }
});

it("reuses fixed label geometry across text changes and solves after removing the height", async () => {
  const f = fixture();
  const render = async (text: string, height?: number) => {
    f.root.render(h(Text, { nativeID: "value", style: { width: 100, height } }, text));
    await f.root.whenCommitted();
  };
  try {
    await render("short", 50);
    const calculate = solveCounter();
    await render("longer", 50);
    if (planned) expect(calculate.calls).toBe(0);
    expect(f.node("value").fields.text).toBe("longer");
    expect(f.node("value").fields.height).toBe(50);
    await render("longer");
    if (planned) expect(calculate.calls).toBe(1);
    expect(f.node("value").fields.height).toBe(20);
  } finally {
    f.dispose();
  }
});

it("reuses view geometry for a recolor while still submitting paint and resizing on width changes", async () => {
  const f = fixture();
  const render = async (backgroundColor: string, width: number) => {
    f.root.render(h(View, { nativeID: "card", style: { width, height: 42, backgroundColor } }));
    await f.root.whenCommitted();
  };
  try {
    await render("#223344", 80);
    const calculate = solveCounter();
    const rectangle = f.node("card").children[0];
    await render("#445566", 80);
    expect(calculate.calls).toBe(0);
    expect(rectangle.fields.color).toBe("0x445566FF");
    await render("#445566", 85);
    expect(calculate.calls).toBe(1);
    expect(rectangle.fields.width).toBe(85);
  } finally {
    f.dispose();
  }
});

it.each([true, false])(
  "relayouts wrapping text with stable font identity %s",
  async (stableFont) => {
    const f = fixture(stableFont);
    const layouts: number[] = [];
    const render = async (title: string) => {
      f.root.render(
        h(
          View,
          { style: { width: 500, height: 300 } },
          h(
            View,
            { style: { position: "absolute", width: 100, height: 50, left: 20, top: 22 } },
            h(
              Text,
              {
                nativeID: "title",
                style: { width: 100 },
                onLayout: (event: unknown) => {
                  const { nativeEvent } = event as { nativeEvent: { layout: { height: number } } };
                  layouts.push(nativeEvent.layout.height);
                },
              },
              title,
            ),
          ),
          h(Pressable, { nativeID: "tile", style: { width: 80, height: 50 } }, h(Text, {}, "Tile")),
        ),
      );
      await f.root.whenCommitted();
    };
    try {
      await render("Short");
      const calculate = solveCounter();
      const measures = flexLayoutStatistics.measures;
      await render("A much longer wrapping title with several words");
      // One incremental Yoga solve that measures only the changed title.
      if (planned) expect(calculate.calls).toBe(1);
      if (planned) expect(flexLayoutStatistics.measures - measures).toBe(1);
      expect(layouts).toEqual([20, 80]);
      const independent = f.scene.snapshot();
      f.root.refreshNative();
      await f.root.whenCommitted();
      expect(f.scene.snapshot()).toEqual(independent);
    } finally {
      f.dispose();
    }
  },
);

it("retains sibling field plans during an isolated title solve and honors new geometry and handlers", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const prepare = vi.fn();
  const glyphWidth = vi.fn((value: string) => value.length * 7);
  const text = {
    prepare,
    metrics: () => ({ lineHeight: 20, width: glyphWidth }),
    preparedFieldFont: () => scene.root,
    readRetainedFontLineHeight: () => 20,
  };
  const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, input, text });
  const pressed: number[] = [];
  let current: NativeViewHandle | null = null;
  const render = async (revision: number, title: string, left: number, disabled = false) => {
    root.render(
      h(
        View,
        { onLayout() {} },
        h(
          View,
          { style: { position: "absolute", left: 0, top: 0, width: 120, height: 80 } },
          h(Text, { nativeID: "title", style: { width: 120 } }, title),
        ),
        h(
          Pressable,
          {
            nativeID: "card",
            ref: (handle) => {
              current = handle;
            },
            style: () => ({ position: "absolute", left, top: 90, width: 160, height: 80 }),
            onPress: () => pressed.push(revision),
            disabled,
          },
          h(Text, { style: { width: 140, height: 40 } }, "Stable card"),
        ),
      ),
    );
    await root.whenCommitted();
  };
  const node = (id: string) => [...scene.nodes.values()].find((item) => item.fields.id === id)!;
  const activate = () => {
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "up" });
  };
  try {
    await render(0, "Short", 0);
    if (planned) expect(glyphWidth).toHaveBeenCalledWith("Stable card");
    if (planned) expect(prepare).toHaveBeenCalled();
    const initialTitleHeight = node("title").fields.height;
    current!.focus();
    scene.emit(node("card"), "focusedChild", "card");
    await root.whenCommitted();
    glyphWidth.mockClear();
    prepare.mockClear();

    const wrappingTitle = "A longer title that wraps";
    await render(1, wrappingTitle, 0);
    if (planned) expect(glyphWidth).not.toHaveBeenCalledWith("Stable card");
    if (planned)
      expect(glyphWidth.mock.calls.filter(([value]) => value === wrappingTitle)).toHaveLength(1);
    if (planned) expect(prepare).not.toHaveBeenCalled();
    expect(Number(node("title").fields.height)).toBeGreaterThan(Number(initialTitleHeight));
    activate();
    expect(pressed).toEqual([1]);

    await render(2, "Short", 48, true);
    const measure = vi.fn();
    current!.measureInWindow(measure);
    expect(measure).toHaveBeenCalledWith(48, 90, 160, 80);
    expect(node("title").fields.height).toBe(initialTitleHeight);
    expect(node("card").fields.focusable).toBe(false);
    activate();
    expect(pressed).toEqual([1]);
  } finally {
    root.unmount();
    input.dispose();
  }
});

it("commits plain Pressable paint across recoloring, child reorder and paint removal", async () => {
  const f = fixture(true);
  async function render(color: string | undefined, order: string[], borderWidth?: number) {
    f.root.render(
      h(
        Pressable,
        {
          nativeID: "painted",
          style: { width: 100, height: 40, backgroundColor: color, borderWidth },
        },
        order.map((id) =>
          h(View, { key: id, nativeID: id, style: { zIndex: id === "behind" ? -1 : 0 } }),
        ),
      ),
    );
    await f.root.whenCommitted();
    return f.node("painted").children;
  }
  try {
    let children = await render("red", ["behind", "first", "second"]);
    expect(children.map((n) => n.fields.id ?? n.type)).toEqual([
      "behind",
      "rectangle",
      "first",
      "second",
    ]);
    const [behind, paint, first, second] = children;
    children = await render("blue", ["behind", "second", "first"]);
    expect(children).toEqual([behind, paint, second, first]);
    expect(paint.fields.color).toBe("0x0000FFFF");

    children = await render(undefined, ["behind", "second"]);
    expect(children).toEqual([behind, second]);
    expect(f.scene.nodes.has(paint.id)).toBe(false);
    expect(f.scene.nodes.has(first.id)).toBe(false);

    children = await render("red", ["behind", "second"], 1);
    expect(children.filter((n) => n.type === "rectangle")).toHaveLength(5);
    children = await render("red", ["behind", "second"]);
    expect(children.map((n) => n.fields.id ?? n.type)).toEqual(["behind", "rectangle", "second"]);
  } finally {
    f.dispose();
  }
});

it("commits replacement Pressable callbacks and refs with the same visual output", async () => {
  const f = fixture();
  const pressed: number[] = [];
  const refs: Array<[string, NativeViewHandle | null]> = [];
  const first = (handle: NativeViewHandle | null) => {
    refs.push(["first", handle]);
  };
  const next = (handle: NativeViewHandle | null) => {
    refs.push(["next", handle]);
  };
  const render = (ref: typeof first, revision: number) =>
    f.root.render(
      h(
        Pressable,
        {
          ref,
          nativeID: "target",
          onPress: () => pressed.push(revision),
          style: () => [{ width: 100, height: 40 }, { backgroundColor: "red" }],
        },
        h(Text, { style: { color: "white" } }, "Same"),
      ),
    );
  try {
    render(first, 1);
    await f.root.whenCommitted();
    f.input.observeFocus("target", true);
    await f.root.whenCommitted();
    const handle = refs[0]?.[1];
    expect(handle).toBeTruthy();

    render(next, 2);
    await f.root.whenCommitted();
    expect(refs).toEqual([
      ["first", handle],
      ["first", null],
      ["next", handle],
    ]);
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    expect(pressed).toEqual([2]);
  } finally {
    f.dispose();
  }
});

it("commits accessibility, disabled state and changing wrapping children on the next render", async () => {
  const f = fixture(true);
  const press = vi.fn();
  let host!: NativeHostContextValue;
  function Probe() {
    host = useNativeHost();
    return null;
  }
  const render = async (disabled: boolean, selected: boolean, title: string, extra: boolean) => {
    f.root.render([
      h(Probe, { key: "probe" }),
      h(Pressable, {
        key: "target",
        nativeID: "target",
        disabled,
        accessibilityRole: "button",
        accessibilityState: { selected },
        "aria-disabled": !disabled,
        style: () => [{ width: 126 }, { backgroundColor: "red" }],
        onPress: press,
        children: () => [
          h(Text, { key: "label", nativeID: "title", style: { width: 84 } }, title),
          extra && h(View, { key: "extra", nativeID: "extra", style: { height: 5 } }),
        ],
      }),
    ]);
    await f.root.whenCommitted();
  };
  try {
    await render(false, false, "Short", false);
    f.input.observeFocus("target", true);
    await f.root.whenCommitted();
    const initialHeight = Number(f.node("title").fields.height);
    expect(host.placement("target")?.accessibility?.state).toMatchObject({
      disabled: false,
      selected: false,
    });

    const title = "A longer title that wraps across several lines";
    await render(true, true, title, true);
    expect(host.placement("target")?.accessibility?.state).toMatchObject({
      disabled: true,
      selected: true,
    });
    expect(f.node("target").fields.focusable).toBe(false);
    expect(f.node("title").fields.text).toBe("A longer\ntitle that\nwraps across\nseveral\nlines");
    expect(f.node("title").fields.height).toBeGreaterThan(initialHeight);
    expect(f.node("extra")).toBeDefined();
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    expect(press).not.toHaveBeenCalled();

    await render(false, false, "Short", false);
    expect(f.node("target").fields.focusable).toBe(true);
    expect(f.node("title").fields.height).toBe(initialHeight);
    expect(f.node("extra")).toBeUndefined();
    f.input.observeFocus("target", true);
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    expect(press).toHaveBeenCalledTimes(1);
  } finally {
    f.dispose();
  }
});

it("matches full catalog layout across unseen titles and simultaneous React updates", async () => {
  const ids = ["frame", "box", "title", "cards", "first", "second", "third"];
  const scenarios = [
    { title: "Nacre", width: 350, left: 80, disabled: false, next: "second" },
    {
      title: "Quiet lanterns shine above the longest river crossing",
      width: 350,
      left: 80,
      disabled: false,
      next: "second",
    },
    { title: "Ibis", width: 350, left: 80, disabled: true, next: "third" },
    {
      title: "Silver thermometers record unusual temperatures",
      width: 350,
      left: 190,
      disabled: false,
      next: "third",
    },
    {
      title: "A brief walk beside a turbulent and unfamiliar ocean",
      width: 300,
      left: 190,
      disabled: false,
      next: "third",
    },
  ] as const;

  async function run(isolated: boolean) {
    const f = fixture(isolated);
    let host!: NativeHostContextValue;
    const refs: Array<[number, boolean]> = [];
    const presses: number[] = [];
    const callbacks: unknown[] = [];
    const calculate = solveCounter();
    const inputSizes: number[] = [];
    const snapshots: unknown[] = [];
    const focused: number[] = [];
    const Probe = () => {
      host = useNativeHost();
      return null;
    };
    try {
      for (const [revision, scenario] of scenarios.entries()) {
        const { title, width, left, disabled, next } = scenario;
        const oldSecond = host?.placement("second")?.global;
        const oldThird = host?.placement("third")?.global;
        calculate.clear();
        f.root.render(
          h(
            View,
            { nativeID: "frame", style: { width, height: 280 } },
            h(Probe),
            h(
              View,
              {
                nativeID: "box",
                style: { position: "absolute", left: 10, top: 8, width: 112, height: 98 },
              },
              h(
                Text,
                {
                  nativeID: "title",
                  style: { width: 112 },
                  onLayout: (event: unknown) => callbacks.push(event),
                },
                title,
              ),
            ),
            h(
              ScrollViewLayer,
              {
                nativeID: "cards",
                scrollTranslation: [0, 0],
                onLayout: (event: unknown) => callbacks.push(event),
                style: { top: 110, height: 70 },
              },
              h(Pressable, {
                nativeID: "first",
                ref: (handle) => {
                  refs.push([revision, handle !== null]);
                },
                onPress: () => presses.push(revision),
                onFocus: () => focused.push(revision),
                accessibilityLabel: "Choice " + revision,
                style: { position: "absolute", left: 0, width: 50, height: 50 },
              }),
              h(Pressable, {
                nativeID: "second",
                disabled,
                style: { position: "absolute", left, width: 50, height: 50 },
              }),
              h(Pressable, {
                nativeID: "third",
                style: { position: "absolute", right: 180, width: 50, height: 50 },
              }),
            ),
          ),
        );
        await f.root.whenCommitted();
        inputSizes.push(calculate.calls);
        if (isolated && revision === 1) {
          if (planned) expect(host.placement("second")?.global).toBe(oldSecond);
          if (planned) expect(host.placement("third")?.global).toBe(oldThird);
        }
        f.input.observeFocus("first", true);
        f.input.dispatch({ key: "select", phase: "down" });
        f.input.dispatch({ key: "select", phase: "up" });
        const before = f.scene.operations.length;
        expect(f.input.dispatch({ key: "right", phase: "down" })).toBe(true);
        const requested = f.scene.operations
          .slice(before)
          .filter((operation) => operation.operation === "set" && operation.field === "gainFocus");
        expect(requested.at(-1)?.node).toBe(f.node(next).id);
        f.input.observeFocus(next, true);
        f.input.dispatch({ key: "right", phase: "up" });
        await f.root.whenCommitted();
        snapshots.push({
          native: f.scene.snapshot(),
          placements: ids.map((id) => {
            const { local, global, focusable, accessibilityLabel } = host.placement(id)!;
            return { local, global, focusable, accessibilityLabel };
          }),
          titleHeight: f.node("title").fields.height,
          focus: f.input.focusedID,
        });
      }
      expect(presses).toEqual([0, 1, 2, 3, 4]);
      expect(focused).toEqual([0, 1, 2, 3, 4]);
      expect(refs).toEqual([
        [0, true],
        [0, false],
        [1, true],
        [1, false],
        [2, true],
        [2, false],
        [3, true],
        [3, false],
        [4, true],
      ]);
      return { inputSizes, snapshots, callbacks };
    } finally {
      f.dispose();
    }
  }

  const full = await run(false);
  const result = await run(true);
  // Every revision changes the title, so each one is one incremental solve.
  if (planned) expect(full.inputSizes).toEqual([1, 1, 1, 1, 1]);
  if (planned) expect(result.inputSizes).toEqual([1, 1, 1, 1, 1]);
  expect(result.snapshots).toEqual(full.snapshots);
  expect(result.callbacks).toEqual(full.callbacks);
});

it("combines a wrapping title with scroll placement and matches a full refresh across reversal", async () => {
  const f = fixture(true);
  const card = createRef<NativeViewHandle>();
  const label = createRef<NativeViewHandle>();
  const measure = vi.fn();
  const measuredLabel = vi.fn();
  const render = async (text: string, offset: number) => {
    f.root.render(
      h(
        View,
        { style: { width: 400, height: 300 } },
        h(
          View,
          { style: { position: "absolute", left: 0, top: 0, width: 100, height: 60 } },
          h(Text, { nativeID: "title", style: { width: 100 } }, text),
        ),
        h(
          ScrollViewLayer,
          { nativeID: "scroll", scrollTranslation: [0, -offset], style: { top: 70 } },
          h(
            Pressable,
            {
              ref: card,
              nativeID: "card",
              style: { position: "absolute", top: 80, width: 90, height: 40 },
            },
            h(
              Text,
              {
                ref: label,
                style: { width: 75, height: 25 },
              },
              "Stable Card",
            ),
          ),
        ),
      ),
    );
    await f.root.whenCommitted();
  };
  try {
    await render("Short", 0);
    const calculate = solveCounter();
    const verifyScroll = async (text: string, offset: number, height: number) => {
      calculate.clear();
      await render(text, offset);
      // The title's new text is one incremental Yoga solve; the scroll only
      // moves retained placements.
      if (planned) expect(calculate.calls).toBe(1);
      expect(f.node("title").fields.height).toBe(height);
      expect(f.node("scroll").fields.translation).toEqual([0, 70 - offset]);
      card.current!.measureInWindow(measure);
      expect(measure).toHaveBeenLastCalledWith(0, 150 - offset, 90, 40);
      label.current!.measureInWindow(measuredLabel);
      expect(measuredLabel).toHaveBeenLastCalledWith(0, 150 - offset, 75, 25);
      const labelBounds = measuredLabel.mock.lastCall;
      const incremental = f.scene.snapshot();
      f.root.refreshNative();
      await f.root.whenCommitted();
      expect(f.scene.snapshot()).toEqual(incremental);
      label.current!.measureInWindow(measuredLabel);
      expect(measuredLabel.mock.lastCall).toEqual(labelBounds);
    };
    await verifyScroll("An unseen description with wrapping lines", 40, 80);
    await verifyScroll("Short again", 0, 20);
  } finally {
    f.dispose();
  }
});

it("keeps an image mounted while scrolling and publishes the latest load callback", async () => {
  const f = fixture(true);
  const image = createRef<NativeViewHandle>();
  const measured = vi.fn(),
    loaded = vi.fn();
  async function render(offset: number, revision: number, source = "pkg:/images/cover.png") {
    f.root.render(
      h(
        ScrollViewLayer,
        { nativeID: "scroll", scrollTranslation: [0, -offset] },
        h(Image, {
          ref: image,
          nativeID: "cover",
          source,
          style: { width: 96, height: 96 },
          onLoad: () => loaded(revision),
        }),
      ),
    );
    await f.root.whenCommitted();
    return f.node("cover").children[0];
  }
  try {
    const poster = await render(0, 0);
    const calculate = solveCounter();
    const before = f.scene.operations.length;
    expect(await render(20, 1)).toBe(poster);
    if (planned) expect(calculate.calls).toBe(0);
    if (planned)
      expect(f.scene.operations.slice(before).some((op) => op.node === poster.id)).toBe(false);
    image.current!.measureInWindow(measured);
    expect(measured).toHaveBeenLastCalledWith(0, -20, 96, 96);
    f.scene.emit(poster, "bitmapWidth", 200);
    f.scene.emit(poster, "bitmapHeight", 200);
    f.scene.emit(poster, "loadStatus", "ready");
    expect(loaded.mock.calls).toEqual([[1]]);

    const next = await render(20, 2, "pkg:/images/second.png");
    expect(next).not.toBe(poster);
    expect(f.scene.nodes.has(poster.id)).toBe(false);
    expect(next.fields.uri).toBe("pkg:/images/second.png");
  } finally {
    f.dispose();
  }
});

it("keeps Yoga authoritative when an isolated label has layout constraints", async () => {
  const f = fixture(true);
  const render = (title: string) =>
    f.root.render(
      h(
        View,
        { style: { position: "absolute", left: 0, top: 0, width: 100, height: 60 } },
        h(Text, { nativeID: "title", style: { width: 90, marginLeft: 5, maxHeight: 35 } }, title),
      ),
    );
  try {
    render("Short");
    await f.root.whenCommitted();
    const calculate = solveCounter();
    render("A wrapping title remains constrained by its authored maximum height");
    await f.root.whenCommitted();
    if (planned) expect(calculate.calls).toBe(1);
    expect(f.node("title").fields.translation).toEqual([5, 0]);
    expect(f.node("title").fields.height).toBe(35);
    const incremental = f.scene.snapshot();
    f.root.refreshNative();
    await f.root.whenCommitted();
    expect(f.scene.snapshot()).toEqual(incremental);
  } finally {
    f.dispose();
  }
});

it("renders equivalent new Text props after a previous style changed during native refresh", async () => {
  const f = fixture(true);
  const original = { width: 75, height: 30, color: "#123456" };
  const label = (style: typeof original) => h(Text, { nativeID: "title", style }, "Same title");
  try {
    f.root.render(label(original));
    await f.root.whenCommitted();
    expect(f.node("title").fields).toMatchObject({ width: 75, color: "0x123456FF" });
    original.width = 125;
    original.color = "#ABCDEF";
    f.root.refreshNative();
    await f.root.whenCommitted();
    expect(f.node("title").fields).toMatchObject({ width: 125, color: "0xABCDEFFF" });
    f.root.render(label({ width: 75, height: 30, color: "#123456" }));
    await f.root.whenCommitted();
    expect(f.node("title").fields).toMatchObject({ width: 75, color: "0x123456FF" });
  } finally {
    f.dispose();
  }
});

it("uses the latest equivalent Text style on an explicit native refresh", async () => {
  const f = fixture(true);
  const first = { width: 75, height: 30, color: "#123456" };
  const latest = { ...first };
  const label = (style: typeof first) => h(Text, { nativeID: "title", style }, "Same title");
  try {
    f.root.render(label(first));
    await f.root.whenCommitted();
    f.root.render(label(latest));
    await f.root.whenCommitted();
    first.width = 98;
    f.root.refreshNative();
    await f.root.whenCommitted();
    expect(f.node("title").fields).toMatchObject({ width: 75, color: "0x123456FF" });
    latest.width = 125;
    latest.color = "#ABCDEF";
    f.root.refreshNative();
    await f.root.whenCommitted();
    expect(f.node("title").fields).toMatchObject({ width: 125, color: "0xABCDEFFF" });
  } finally {
    f.dispose();
  }
});

it("refreshes each owner of a mutated shared style without rewriting a clean sibling", async () => {
  const f = fixture(true);
  const style = { width: 75, height: 30, color: "#123456" };
  const clean = { width: 80, height: 30, color: "#223344" };
  try {
    f.root.render(
      h(
        View,
        null,
        h(Text, { nativeID: "left", style }, "Left"),
        h(Text, { nativeID: "right", style }, "Right"),
        h(Text, { nativeID: "clean", style: clean }, "Clean"),
      ),
    );
    await f.root.whenCommitted();
    const left = f.node("left");
    const right = f.node("right");
    const unrelated = f.node("clean");
    const before = f.scene.operations.length;
    style.width = 125;
    style.color = "#ABCDEF";
    f.root.refreshNative();
    await f.root.whenCommitted();
    expect(left.fields).toMatchObject({ width: 125, color: "0xABCDEFFF" });
    expect(right.fields).toMatchObject({ width: 125, color: "0xABCDEFFF" });
    expect(unrelated.fields).toMatchObject({ width: 80, color: "0x223344FF" });
    expect(f.scene.operations.slice(before).filter((op) => op.node === unrelated.id)).toEqual([]);
  } finally {
    f.dispose();
  }
});

it("rebinds a Text ref when its native output is equivalent", async () => {
  const f = fixture(true);
  const first = vi.fn();
  const latest = vi.fn();
  const label = (ref: (handle: NativeViewHandle | null) => void) =>
    h(Text, { nativeID: "title", style: { width: 75, height: 30 }, ref }, "Same title");
  try {
    f.root.render(label(first));
    await f.root.whenCommitted();
    const handle = first.mock.calls[0][0];
    expect(handle.nativeID).toBe("title");
    f.root.render(label(latest));
    await f.root.whenCommitted();
    expect(first).toHaveBeenLastCalledWith(null);
    expect(latest).toHaveBeenCalledExactlyOnceWith(handle);
  } finally {
    f.dispose();
  }
});

it("keeps committed focus and ref bindings current when Pressable retains native output", async () => {
  const f = fixture();
  const stableStyle = markPressableStyle({ width: 100, height: 40, backgroundColor: "blue" });
  const stableText = h(Text, null, "Same card");
  const refs: Array<[number, NativeViewHandle | null]> = [];
  const invoked: string[] = [];
  const refCleanups: number[] = [];
  const compiledKeys = ["nativeID", "accessibilityRole"] as const;
  let owner!: NativeHostContextValue;
  function Probe() {
    owner = useNativeHost();
    return null;
  }
  const render = async (revision: number) => {
    f.root.render([
      h(Probe, { key: "probe" }),
      markPressableElement(
        h(
          Pressable,
          {
            key: "card",
            nativeID: "card",
            ref(value: NativeViewHandle | null) {
              refs.push([revision, value]);
              if (value && revision === 1)
                return () => {
                  refCleanups.push(revision);
                };
            },
            style: () => stableStyle,
            accessibilityRole: "button",
            onFocusCapture: () => invoked.push("capture" + revision),
            onFocus(this: void) {
              expect(this).toBeUndefined();
              invoked.push("focus" + revision);
            },
            onPress: () => invoked.push("press" + revision),
          },
          stableText,
        ),
        compiledKeys,
      ),
    ]);
    await f.root.whenCommitted();
  };
  try {
    await render(1);
    const bindings = owner.placement("card")?.focusEvents;
    expect(bindings).toBeDefined();
    const original = refs[0][1];
    expect(original).toBeTruthy();
    await render(2);
    expect(owner.placement("card")?.focusEvents).toBe(bindings);
    expect(refs).toEqual([
      [1, original],
      [2, original],
    ]);
    expect(refCleanups).toEqual([1]);
    f.input.observeFocus("card", true);
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    expect(invoked).toEqual(["capture2", "focus2", "press2"]);
  } finally {
    f.dispose();
  }
});

it.each([false, true])(
  "keeps an unfinished Pressable render from publishing its event binding with compiler tag %s",
  async (compiled) => {
    const f = fixture();
    const paint = markPressableStyle({ width: 100, height: 40, backgroundColor: "blue" });
    const content = h(Text, null, "Same card");
    const propsOrder = ["nativeID", "accessibilityRole"] as const;
    const pressed: number[] = [];
    let revise!: (revision: number) => void;
    let started!: () => void;
    const speculative = new Promise<void>((resolve) => {
      started = resolve;
    });
    const blocked = new Promise<never>(() => {});
    function Barrier({ revision }: { revision: number }) {
      if (revision === 2) {
        started();
        throw blocked;
      }
      return null;
    }
    function Screen() {
      const [revision, update] = useState(1);
      revise = update;
      const card = h(
        Pressable,
        {
          nativeID: "catalog",
          style: () => paint,
          accessibilityRole: "button",
          onPress: () => pressed.push(revision),
        },
        content,
      );
      return h(
        Suspense,
        { fallback: null },
        compiled ? markPressableElement(card, propsOrder) : card,
        h(Barrier, { revision }),
      );
    }
    try {
      f.root.render(h(Screen));
      await f.root.whenCommitted();
      f.input.observeFocus("catalog", true);
      startTransition(() => revise(2));
      await speculative;

      f.input.dispatch({ key: "select", phase: "down" });
      f.input.dispatch({ key: "select", phase: "up" });
      expect(pressed).toEqual([1]);
    } finally {
      f.dispose();
    }
  },
);

it("reads current inherited accessibility fields before reusing compiled Pressable output", async () => {
  const f = fixture();
  const paint = markPressableStyle({ width: 100, height: 40 });
  const child = h(Text, null, "Selection");
  const keys = ["nativeID", "accessibilityRole"] as const;
  let owner!: NativeHostContextValue;
  function Probe() {
    owner = useNativeHost();
    return null;
  }
  const render = async () => {
    f.root.render([
      h(Probe, { key: "probe" }),
      markPressableElement(
        h(
          Pressable,
          {
            key: "card",
            nativeID: "card",
            accessibilityRole: "button",
            style: () => paint,
          },
          child,
        ),
        keys,
      ),
    ]);
    await f.root.whenCommitted();
    return owner.placement("card")?.accessibility?.state.selected;
  };
  const property = "aria-selected";
  try {
    expect(await render()).toBeUndefined();
    Object.defineProperty(Object.prototype, property, { configurable: true, value: true });
    expect(await render()).toBe(true);
    Reflect.deleteProperty(Object.prototype, property);
    expect(await render()).toBeUndefined();
  } finally {
    Reflect.deleteProperty(Object.prototype, property);
    f.dispose();
  }
});

it("retains a stretched status label's geometry while replacing text and remeasures dependent widths", async () => {
  const f = fixture(true);
  const sibling = h(View, { nativeID: "neighbor", style: { width: 300, height: 100 } });
  async function render(
    text: string,
    width: number,
    alignItems?: "flex-start",
    alignSelf?: "flex-start",
  ) {
    f.root.render(
      h(
        View,
        { style: { width, height: 320, alignItems } },
        h(
          Text,
          { nativeID: "position", style: { height: 54, ...(alignSelf && { alignSelf }) } },
          text,
          " of ",
          72,
        ),
        sibling,
      ),
    );
    await f.root.whenCommitted();
  }
  try {
    await render("1", 550);
    expect(f.node("position").fields).toMatchObject({ text: "1 of 72", width: 550, height: 54 });
    const calculate = solveCounter();
    await render("An updated wider position", 550);
    if (planned) expect(calculate.calls).toBe(0);
    const retained = { ...f.node("position").fields };
    f.root.refreshNative();
    await f.root.whenCommitted();
    expect(f.node("position").fields).toEqual(retained);
    calculate.clear();
    await render("3", 320);
    if (planned) expect(calculate.calls).toBe(1);
    expect(f.node("position").fields).toMatchObject({ text: "3 of 72", width: 320 });
    calculate.clear();
    if (planned) {
      Object.defineProperty(Object.prototype, "alignSelf", {
        configurable: true,
        value: "flex-start",
      });
      try {
        await render("Inherited alignment", 320);
        expect(calculate.calls).toBe(1);
      } finally {
        Reflect.deleteProperty(Object.prototype, "alignSelf");
      }
    } else {
      await render("Authored alignment", 320, undefined, "flex-start");
    }
    expect(f.node("position").fields.width).toBeLessThan(320);
    await render("3", 320, "flex-start");
    expect(f.node("position").fields.width).toBeLessThan(320);
    calculate.clear();
    await render("A wider position", 320, "flex-start");
    if (planned) expect(calculate.calls).toBe(1);
    expect(f.node("position").fields.width).toBeGreaterThan(54);
  } finally {
    f.dispose();
  }
});
