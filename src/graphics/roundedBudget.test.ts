import { createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createDirectReconciler } from "../direct/reconciler";
import { DirectScene } from "../direct/scene";
import { developmentWarnings } from "../host/degrade.fixture";
import type { SceneFields } from "../scene/sceneGraph.types";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { countRoundedRectangles } from "./roundedBudget";

const warnings = developmentWarnings();
const viewport = { width: 200, height: 100 };
const text = { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 10 }) };
afterEach(() => {
  vi.useRealTimers();
});

it("counts only painted rounded rectangles inside visible transformed clips", () => {
  const scene = new RecordingSceneGraph();
  function add(type: string, fields: SceneFields, parent = scene.root) {
    const node = scene.create(type);
    scene.insert(parent, node);
    for (const [name, value] of Object.entries(fields)) scene.set(node, name, value);
    return node;
  }
  const effect = add("effect", { borderRadius: [4, 4, 4, 4] });
  const box = { effect, color: "0xFFFFFFFF", width: 10, height: 10 };
  const row = add("group", {
    id: "row",
    translation: [160, 0],
    scale: [2, 1],
    clippingRect: [0, 0, 50, 20],
  });
  add("rectangle", box, row);
  add("rectangle", { ...box, translation: [19, 0] }, row);
  add("rectangle", { ...box, translation: [20, 0] }, row);
  add("rectangle", { ...box, translation: [0, 20] }, row);
  add("rectangle", { ...box, visible: false }, row);
  add("rectangle", { ...box, opacity: 0 }, row);
  add("rectangle", { ...box, width: 0 }, row);
  add("rectangle", { ...box, color: "0x00000000" }, row);
  add("rectangle", box, add("group", { visible: false }));
  add("rectangle", box, add("group", { opacity: 0 }));
  add("rectangle", { width: 10, height: 10 });
  add("rectangle", { ...box, effect: add("effect", {}) });
  const ring = add("effect", { borderRadius: [5, 5, 5, 5], borderWidth: 2 });
  add("rectangle", { ...box, effect: ring, color: "0x00000000" }, add("group", { id: "ring" }));
  expect(countRoundedRectangles(scene.root, viewport)).toEqual({
    count: 3,
    groups: [
      { id: "row", count: 2 },
      { id: "ring", count: 1 },
    ],
  });
});

it("includes the visible part of an outer stroke at a clipped edge", () => {
  vi.useFakeTimers();
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { text, viewport });
  const root = createDirectReconciler(scene);
  const white = "0xFFFFFFFF";
  const clear = "0x00000000";
  const box = (left: number, color: string, fill: string) =>
    h("group", {
      layout: {
        style: { position: "absolute", left, width: 20, height: 20, borderRadius: 8 },
        border: 3,
        compactPaint: { kind: "surface", color, fill },
      },
    });
  try {
    for (const [left, color, fill, count] of [
      [199, white, clear, 1],
      [200, white, clear, 0],
      [199, clear, white, 0],
      [-19, white, clear, 1],
      [-20, white, clear, 0],
    ] as const) {
      root.render(h("group", { layout: { style: viewport } }, box(left, color, fill)));
      expect(countRoundedRectangles(port.root, viewport).count).toBe(count);
      expect(countRoundedRectangles(scene.root, viewport).count).toBe(count);
    }
  } finally {
    root.unmount();
  }
});

it("counts rounded gradients with visible stops over a transparent base", () => {
  vi.useFakeTimers();
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { text, viewport });
  const root = createDirectReconciler(scene);
  const clear = "0x00000000";
  const gradient = (borderRadius: number, end: string) =>
    h(
      "rectangle",
      { fields: { color: clear }, layout: { style: { width: 12, height: 12 } } },
      h("effect", {
        fields: { gradientStyle: "linear", gradientColors: [clear, end] },
        layout: { resource: true, radiusStyle: { borderRadius } },
      }),
    );
  try {
    for (const [radius, end, count] of [
      [4, "0xFFFFFFFF", 1],
      [0, "0xFFFFFFFF", 0],
      [4, clear, 0],
    ] as const) {
      root.render(gradient(radius, end));
      expect(countRoundedRectangles(port.root, viewport).count).toBe(count);
      expect(countRoundedRectangles(scene.root, viewport).count).toBe(count);
    }
  } finally {
    root.unmount();
  }
});

it("agrees with the physical scene for a single rectangle and a border decoration", () => {
  vi.useFakeTimers();
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { text, viewport });
  const root = createDirectReconciler(scene);
  const style = { width: 20, height: 20, borderRadius: 5 };
  const fields = { color: "0x00000000" };
  const color = "0xFFFFFFFF";
  try {
    root.render(
      h(
        "group",
        { fields: { id: "frame" }, layout: { style } },
        h("rectangle", {
          fields,
          layout: {
            decoration: "surface",
            border: 2,
            radiusStyle: style,
            compactPaint: { kind: "border", color },
          },
        }),
        h("rectangle", {
          fields,
          layout: {
            style,
            border: 1,
            roundedSurfaceRect: true,
            compactPaint: { kind: "surface", color, fill: fields.color },
          },
        }),
      ),
    );
    const recorded = countRoundedRectangles(port.root, viewport);
    expect(recorded.count).toBe(2);
    expect(countRoundedRectangles(scene.root, viewport)).toEqual(recorded);
    root.render(
      h("group", {
        layout: {
          style: { ...style, borderRadius: 2 },
          border: 2,
          compactPaint: { kind: "surface", fill: color, color },
        },
      }),
    );
    expect(countRoundedRectangles(port.root, viewport).count).toBe(0);
    expect(countRoundedRectangles(scene.root, viewport).count).toBe(0);
  } finally {
    root.unmount();
  }
});

function fixture() {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { text, viewport });
  const root = createDirectReconciler(scene);
  const render = (count: number) => {
    const style = { position: "absolute", width: 10, height: 10, borderRadius: 4 };
    root.render(
      h(
        "group",
        { fields: { id: "shelf" }, layout: { style: viewport } },
        Array.from({ length: count }, (_, key) =>
          h("group", {
            key,
            layout: { style, compactPaint: { kind: "surface", fill: "red", color: "white" } },
          }),
        ),
      ),
    );
    const recorded = countRoundedRectangles(port.root, viewport);
    expect(recorded.count).toBe(count);
    expect(countRoundedRectangles(scene.root, viewport)).toEqual(recorded);
  };
  return { render, root };
}

it("leaves no timer on plain screens or after the last shared effect retires", () => {
  vi.useFakeTimers();
  const { render, root } = fixture();
  try {
    render(0);
    expect(vi.getTimerCount()).toBe(0);
    render(221);
    expect(vi.getTimerCount()).toBe(1);
    render(0);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(warnings.count("C03_ROUNDED_BUDGET")).toBe(0);
  } finally {
    root.unmount();
  }
});

it("schedules and cancels samples for explicit rectangle effects outside the pool", () => {
  vi.useFakeTimers();
  const scene = new DirectScene(new RecordingSceneGraph(), { text, viewport });
  const root = createDirectReconciler(scene);
  const render = (rounded: boolean) =>
    root.render(
      h(
        "rectangle",
        { layout: { style: viewport } },
        rounded
          ? h("effect", { layout: { resource: true, radiusStyle: { borderRadius: 4 } } })
          : null,
      ),
    );
  try {
    render(true);
    expect(vi.getTimerCount()).toBe(1);
    render(false);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    root.unmount();
  }
});

it("warns once above 220, after commits settle and at most once a second", () => {
  vi.useFakeTimers();
  const { render, root } = fixture();
  try {
    render(219);
    vi.advanceTimersByTime(200);
    expect(warnings.count("C03_ROUNDED_BUDGET")).toBe(0);
    render(221);
    vi.advanceTimersByTime(400);
    render(220);
    vi.advanceTimersByTime(600);
    expect(warnings.count("C03_ROUNDED_BUDGET")).toBe(0);
    render(221);
    vi.advanceTimersByTime(500);
    expect(warnings.count("C03_ROUNDED_BUDGET")).toBe(0);
    vi.advanceTimersByTime(500);
    expect(warnings.all()).toContainEqual(expect.stringContaining("shelf (221)"));
    render(222);
    vi.advanceTimersByTime(1000);
    expect(warnings.count("C03_ROUNDED_BUDGET")).toBe(1);
  } finally {
    root.unmount();
  }
});

it("keeps the sample interval across an empty root and stops sampling after warning", () => {
  vi.useFakeTimers();
  const { render, root } = fixture();
  try {
    render(220);
    vi.advanceTimersByTime(150);
    root.render(null);
    render(221);
    vi.advanceTimersByTime(999);
    expect(warnings.count("C03_ROUNDED_BUDGET")).toBe(0);
    vi.advanceTimersByTime(1);
    expect(warnings.count("C03_ROUNDED_BUDGET")).toBe(1);
    render(222);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    root.unmount();
  }
});

it("drops a pending sample when the screen unmounts", () => {
  vi.useFakeTimers();
  const { render, root } = fixture();
  render(221);
  root.unmount();
  vi.advanceTimersByTime(1000);
  expect(warnings.count("C03_ROUNDED_BUDGET")).toBe(0);
});

it("does not warn for a production commit", () => {
  vi.useFakeTimers();
  vi.stubGlobal("__DEV__", false);
  const { render, root } = fixture();
  try {
    render(221);
    vi.advanceTimersByTime(1000);
    expect(warnings.count("C03_ROUNDED_BUDGET")).toBe(0);
  } finally {
    root.unmount();
  }
});
