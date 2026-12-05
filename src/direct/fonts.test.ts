import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { FontResources } from "../layout/FontResources";
import { resetDevWarnings } from "../host/degrade";
import type { LayoutStyle } from "../layout/flexLayout";
import type { SystemLabelSize, TextMetricProvider } from "../layout/textLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { DirectScene } from "./scene";
import { createDirectReconciler } from "./reconciler";
import { createDirectRoot } from "./root";
import { Text } from "../react-native/primitives";

const face = {
  units: 100,
  ascent: 70,
  descent: -30,
  gap: 0,
  missing: 25,
  ascii: String.fromCharCode(50).repeat(128),
  ranges: [[0x1f600, String.fromCharCode(100)]] as const,
};
const label = (key: string, text: string, style: LayoutStyle) =>
  h("label", { key, layout: { scalarText: text, style } });
const viewport = { width: 600, height: 300 };

it("refreshes a custom font's measurements and drawing handle without changing React props", async () => {
  const port = new RecordingSceneGraph();
  let width = 7;
  let height = 12;
  let font = port.create("font");
  const layout = vi.fn();
  const root = createDirectRoot(port, {
    viewport,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: height, width: (value) => value.length * width }),
      font: () => font,
    },
  });
  try {
    root.render(
      h(
        Text,
        {
          nativeID: "caption",
          style: { alignSelf: "flex-start", lineHeight: 20 },
          onLayout: layout,
        },
        "abcd",
      ),
    );
    await root.whenCommitted();
    const caption = [...port.nodes.values()].find((node) => node.fields.id === "caption")!;
    expect(caption.fields).toMatchObject({ width: 28, lineSpacing: 8, font });
    width = 12;
    height = 16;
    font = port.create("font");
    root.refreshNative();
    await root.whenCommitted();
    expect(caption.fields).toMatchObject({ width: 48, lineSpacing: 4, font });
    expect(layout).toHaveBeenLastCalledWith(
      expect.objectContaining({
        nativeEvent: expect.objectContaining({ layout: expect.objectContaining({ width: 48 }) }),
      }),
    );
  } finally {
    root.unmount();
  }
});

it("measures from selected physical tables and retains an immediately paintable font across screen mounts", () => {
  const port = new RecordingSceneGraph();
  const never = vi.fn((): never => {
    throw Error("Native measurement requested");
  });
  const source = new FontResources(
    port,
    { ready: never, metrics: never },
    {
      defaultFamily: "Regular",
      assets: { Regular: "pkg:/R.ttf", Bold: "pkg:/B.ttf" },
      families: { Body: { normal: { 400: "Regular", 700: "Bold" } } },
    },
  );
  const scene = new DirectScene(port, {
    viewport,
    text: source,
    packagedFontMetrics: { Regular: face, Bold: face },
  });
  const root = createDirectReconciler(scene);
  const style = { fontFamily: "Body", fontWeight: "700", fontSize: 20, alignSelf: "flex-start" };
  root.render(h("group", null, label("a", "A😀", style), label("b", "b", style)));
  const [a, b] = port.root.children.find((n) => n.type === "group")!.children;
  expect(a.fields.width).toBe(30);
  expect(a.fields.font).toBe(b.fields.font);
  const fonts = port.root.children.filter((n) => n.type === "font");
  expect(fonts).toHaveLength(1);
  expect(fonts[0].fields).toMatchObject({ uri: "pkg:/B.ttf", size: 20 });
  expect(never).not.toHaveBeenCalled();
  root.render(h("group", null, label("b", "new", style)));
  expect(port.root.children).toContain(fonts[0]);
  root.render(h("group", null, label("b", "new", { ...style, fontSize: 10 })));
  const sizes = () => port.root.children.filter((n) => n.type === "font").map((n) => n.fields.size);
  expect(sizes()).toEqual([20, 10]);
  root.render(h("group", null, label("again", "remount", style)));
  const [remounted] = port.root.children.find((n) => n.type === "group")!.children;
  expect(remounted.fields.font).toBe(a.fields.font);
  expect(sizes()).toEqual([20, 10]);
  root.unmount();
  expect(port.root.children).toHaveLength(0);
});

it("does not reuse an invalidated idle font and releases both observations", () => {
  const port = new RecordingSceneGraph();
  const observers = new Set<() => void>();
  const source: TextMetricProvider = {
    prepare() {},
    metrics: () => ({ lineHeight: 20, width: () => 10 }),
    fontAsset: () => "pkg:/R.ttf",
    fontFamily: () => "Regular",
    observeLabelFont(_font, invalidate) {
      observers.add(invalidate);
      return () => observers.delete(invalidate);
    },
  };
  const root = createDirectReconciler(
    new DirectScene(port, { viewport, text: source, packagedFontMetrics: { Regular: face } }),
  );
  const fonts = () => port.root.children.filter((node) => node.type === "font");
  try {
    root.render(label("a", "a", { fontSize: 20 }));
    const first = fonts()[0];
    root.render(null);
    expect(fonts()).toEqual([first]);
    expect(observers.size).toBe(1);
    for (const invalidate of observers) invalidate();

    root.render(label("b", "b", { fontSize: 20 }));
    expect(fonts()).toHaveLength(1);
    expect(fonts()[0]).not.toBe(first);
    expect(observers.size).toBe(1);
  } finally {
    root.unmount();
  }
  expect(fonts()).toEqual([]);
  expect(observers.size).toBe(0);
});

it("evicts the oldest idle drawing faces without removing a live face", () => {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, {
    viewport,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: () => 10 }),
      fontAsset: () => "pkg:/R.ttf",
      fontFamily: () => "Regular",
    },
    packagedFontMetrics: { Regular: face },
  });
  const root = createDirectReconciler(scene);
  try {
    for (let size = 10; size <= 36; size++) {
      root.render(
        h(
          "group",
          null,
          label("live", "live", { fontSize: 8 }),
          label("current", "new", { fontSize: size }),
        ),
      );
    }
    const sizes = port.root.children
      .filter((node) => node.type === "font")
      .map((node) => node.fields.size);
    expect(sizes).toEqual([8, ...Array.from({ length: 25 }, (_, i) => i + 12)]);
  } finally {
    root.unmount();
  }
  expect(port.root.children).toHaveLength(0);
});

it("estimates a missing table once and paints its real asset without asking for readiness", () => {
  vi.stubGlobal("__DEV__", true);
  resetDevWarnings();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const port = new RecordingSceneGraph();
    const never = vi.fn((): never => {
      throw Error("must use estimated advances");
    });
    const text = {
      prepare: never,
      metrics: never,
      font: never,
      fontFamily: () => "Missing",
      fontAsset: () => "pkg:/missing.ttf",
    };
    const scene = new DirectScene(port, { viewport, text });
    const root = createDirectReconciler(scene);
    root.render(
      h(
        "group",
        null,
        label("a", "test", { fontSize: 10, alignSelf: "flex-start" }),
        label("b", "two", { fontSize: 12 }),
      ),
    );
    expect(
      port.root.children.find((n) => n.type === "group")!.children[0].fields.width,
    ).toBeCloseTo(24.8);
    expect(never).not.toHaveBeenCalled();
    expect(warn.mock.calls.filter(([code]) => code === "C04_FONT_ESTIMATE")).toHaveLength(1);
    root.unmount();
  } finally {
    warn.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("fits just the current system label after its commit, retains the fit on recolour, and drops stale replies", async () => {
  const port = new RecordingSceneGraph();
  const replies: ((sizes: SystemLabelSize[]) => void)[] = [];
  const text: TextMetricProvider = {
    prepare() {},
    metrics() {
      return { lineHeight: 20, width: (s) => 10 * s.length };
    },
    nativeLabelFont: () => "font:SmallSystemFont",
    measureSystemLabels: () => new Promise((resolve) => replies.push(resolve)),
  };
  const scene = new DirectScene(port, { viewport, text });
  const root = createDirectReconciler(scene);
  const render = (value: string, color = "red") =>
    root.render(label("label", value, { fontSize: 16, width: 80, height: 20, color }));
  render("first");
  await root.whenCommitted();
  const ref = port.root.children[0];
  expect(ref.fields.text).toBe("first");
  expect(replies).toHaveLength(1);
  render("next");
  port.operations.length = 0;
  replies[0]([{ width: 150, height: 40 }]);
  await Promise.resolve();
  await Promise.resolve();
  expect(port.operations).toEqual([]);
  replies[1]([{ width: 100, height: 40 }]);
  await Promise.resolve();
  await Promise.resolve();
  expect(ref.fields.scale).toEqual([0.5, 0.5]);
  expect(ref.fields.width).toBe(160);
  port.operations.length = 0;
  render("next", "blue");
  expect(port.operations.map((op) => op.field)).toEqual(["color"]);
  expect(replies).toHaveLength(2);
  render("leaving");
  root.unmount();
  port.operations.length = 0;
  replies[2]([{ width: 100, height: 40 }]);
  await Promise.resolve();
  await Promise.resolve();
  expect(port.operations).toEqual([]);
});

it("retains a readable estimated system Label after its size request fails", async () => {
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  resetDevWarnings();
  const port = new RecordingSceneGraph(),
    errors = vi.fn();
  const measureSystemLabels = vi.fn(async () => {
    throw new Error("measurement unavailable");
  });
  const scene = new DirectScene(port, {
    viewport,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value) => value.length * 10 }),
      nativeLabelFont: () => "font:SmallSystemFont",
      measureSystemLabels,
    },
    onError: errors,
  });
  const root = createDirectReconciler(scene);
  try {
    root.render(label("caption", "Play", { fontSize: 16, width: 80, height: 20 }));
    const ref = port.root.children[0],
      before = { ...ref.fields };
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(ref.fields).toEqual(before);
    expect(ref.fields).toMatchObject({
      text: "Play",
      width: 80,
      height: 20,
      font: "font:SmallSystemFont",
    });
    expect(measureSystemLabels).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.map(([code]) => code)).toEqual(["C04_SYSTEM_FONT_MEASURE"]);
    expect(errors).not.toHaveBeenCalled();
  } finally {
    root.unmount();
    warn.mockRestore();
    vi.unstubAllGlobals();
    resetDevWarnings();
  }
});
