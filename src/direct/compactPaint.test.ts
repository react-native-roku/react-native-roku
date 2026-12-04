import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createDirectReconciler } from "./reconciler";
import { DirectScene } from "./scene";

const corners = ["tl", "tr", "br", "bl"] as const;
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 16, width: (value: string) => value.length * 8 }),
};

it("owns all four native corners and their readiness gate as one paint input", () => {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { viewport: { width: 200, height: 100 }, text });
  const root = createDirectReconciler(scene);
  const observe = vi.fn();
  const paint = (ready: boolean, radius: number) =>
    h(
      "group",
      { layout: { style: { width: 100, height: 60 } } },
      h(
        "maskGroup",
        {
          layout: {
            decoration: "background",
            paintWrapper: true,
            radiusStyle: { borderRadius: radius },
            compactPaint: { kind: "corners", corners, enabled: true, ready, observe },
          },
        },
        h(
          "label",
          { fields: { id: "child" }, layout: { style: { width: 30, height: 20 } } },
          "Text",
        ),
      ),
    );
  try {
    root.render(paint(false, 8));
    const owner = port.root.children[0];
    const a = owner.children[0],
      b = a.children[0],
      c = b.children[0],
      d = c.children[0];
    const gate = d.children[0],
      child = gate.children[0];
    expect([a, b, c, d].map((n) => n.fields.maskUri)).toEqual(corners);
    expect([a, b, c, d].map((n) => n.fields.maskOffset)).toEqual([
      [0, 0],
      [92, 0],
      [92, 52],
      [0, 52],
    ]);
    expect(gate.fields.visible).toBe(false);
    port.emit(c, "maskBitmapWidth", 257);
    expect(observe).toHaveBeenCalledWith(2, "width", 257);
    port.operations.length = 0;
    root.render(paint(true, 8));
    expect(scene.visits).toBe(1);
    expect(scene.lastSolves).toBe(0);
    expect(scene.writes).toBe(1);
    expect(gate.fields.visible).toBe(true);
    expect(gate.children[0]).toBe(child);
    root.render(paint(true, 12));
    expect(scene.visits).toBe(1);
    expect(c.fields.maskOffset).toEqual([88, 48]);
    expect(port.operations.filter((x) => x.operation === "create")).toHaveLength(0);
  } finally {
    root.unmount();
  }
  expect(port.nodes.size).toBe(1);
});

it("updates the owned native rounded effect in place", () => {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { viewport: { width: 100, height: 60 }, text });
  const root = createDirectReconciler(scene);
  const surface = (color: string) =>
    h("rectangle", {
      fields: { color: "white" },
      layout: {
        decoration: "surface",
        border: 2,
        radiusStyle: { borderRadius: 14 },
        compactPaint: { kind: "border", color },
      },
    });
  try {
    root.render(surface("blue"));
    const rectangle = port.root.children[0],
      effect = rectangle.children[0];
    expect(rectangle.fields.effect).toBe(effect);
    expect(effect.fields).toEqual({
      borderWidth: 2,
      borderColor: "blue",
      borderRadius: [12, 12, 12, 12],
    });
    root.render(surface("red"));
    expect(rectangle.children[0]).toBe(effect);
    expect(effect.fields.borderColor).toBe("red");
    expect(scene.visits).toBe(1);
    expect(scene.writes).toBe(1);
  } finally {
    root.unmount();
  }
});

it("retains the semantic group when a decorated leaf gains and loses authored children", () => {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { viewport: { width: 200, height: 120 }, text });
  const root = createDirectReconciler(scene);
  const style = { width: 80, height: 40, borderRadius: 24 };
  const leaf = h("group", {
    fields: { id: "ring" },
    layout: { style, border: 2, compactPaint: { kind: "surface", fill: "red", color: "white" } },
  });
  try {
    root.render(leaf);
    const owner = port.root.children[0],
      rect = owner.children[0],
      effect = rect.children[0];
    expect(rect.fields).toMatchObject({
      translation: [2, 2],
      width: 76,
      height: 36,
      color: "red",
      effect,
    });
    expect(effect.fields.borderRadius).toEqual([18, 18, 18, 18]);
    root.render(
      h(
        "group",
        { fields: { id: "ring" }, layout: { style } },
        h("group", { fields: { id: "child" }, layout: { style: { width: 4, height: 4 } } }),
      ),
    );
    expect(port.root.children[0]).toBe(owner);
    expect(owner.children.map((n) => n.fields.id)).toEqual(["child"]);
    expect(port.nodes.has(rect.id)).toBe(false);
    root.render(leaf);
    expect(port.root.children[0]).toBe(owner);
    expect(owner.children[0].fields.effect).toBe(owner.children[0].children[0]);
  } finally {
    root.unmount();
  }
  expect(port.nodes.size).toBe(1);
});

it("projects all four nested mask offsets when the enclosing scroll moves", () => {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, { viewport: { width: 200, height: 100 }, text });
  const root = createDirectReconciler(scene);
  const render = (x: number) =>
    root.render(
      h(
        "maskGroup",
        { layout: { style: { width: 200, height: 100 } } },
        h(
          "group",
          { layout: { style: { width: 80, height: 40 }, scrollTranslation: [x, 6] } },
          h("maskGroup", {
            layout: {
              decoration: "background",
              paintWrapper: true,
              radiusStyle: { borderRadius: 8 },
              compactPaint: { kind: "corners", corners, enabled: true, ready: true, observe() {} },
            },
          }),
        ),
      ),
    );
  try {
    render(18);
    const a = port.root.children[0].children[0].children[0],
      b = a.children[0],
      c = b.children[0],
      d = c.children[0];
    expect([a, b, c, d].map((n) => n.fields.maskOffset)).toEqual([
      [18, 6],
      [90, 6],
      [90, 38],
      [18, 38],
    ]);
    render(-22);
    expect([a, b, c, d].map((n) => n.fields.maskOffset)).toEqual([
      [-22, 6],
      [50, 6],
      [50, 38],
      [-22, 38],
    ]);
    expect(scene.lastSolves).toBe(0);
  } finally {
    root.unmount();
  }
  expect(port.listenerCount).toBe(0);
});
