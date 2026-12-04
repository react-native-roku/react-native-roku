import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { FontResources } from "../layout/FontResources";
import { resetDevWarnings } from "../host/degrade";
import type { LayoutStyle } from "../layout/flexLayout";
import type { SystemLabelSize, TextMetricProvider } from "../layout/textLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { DirectScene } from "./scene";
import { createDirectReconciler } from "./reconciler";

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

it("measures from selected physical tables and shares an immediately paintable font until its last label leaves", () => {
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
  let fonts = port.root.children.filter((n) => n.type === "font");
  expect(fonts).toHaveLength(1);
  expect(fonts[0].fields).toMatchObject({ uri: "pkg:/B.ttf", size: 20 });
  expect(never).not.toHaveBeenCalled();
  root.render(h("group", null, label("b", "new", style)));
  expect(port.root.children).toContain(fonts[0]);
  root.render(h("group", null, label("b", "new", { ...style, fontSize: 10 })));
  expect(port.root.children).not.toContain(fonts[0]);
  fonts = port.root.children.filter((n) => n.type === "font");
  expect(fonts).toHaveLength(1);
  expect(fonts[0].fields.size).toBe(10);
  root.unmount();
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
