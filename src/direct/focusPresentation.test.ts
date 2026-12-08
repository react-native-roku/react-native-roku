import { createElement as h } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { DirectFocusPresentation } from "./focusPresentation";
import { type Element } from "./node";
import { createDirectReconciler } from "./reconciler";
import { DirectScene } from "./scene";

function fixture() {
  const port = new RecordingSceneGraph();
  const scene = new DirectScene(port, {
    viewport: { width: 300, height: 100 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
  });
  const root = createDirectReconciler(scene);
  const render = (covered = false) =>
    root.render(
      h(
        "group",
        { layout: { style: { display: covered ? "none" : "flex" } } },
        h("group", {
          fields: { id: "card", opacity: 0.25 },
          layout: { style: { width: 50, height: 20 } },
        }),
      ),
    );
  render();
  const parent = scene.root.children[0] as Element,
    card = parent.children[0] as Element;
  const writer = new DirectFocusPresentation(
    scene,
    () => root.mounted,
    (node, key, value) => {
      port.set(node.ref!, key, value);
      node.applied[key] = value;
    },
  );
  return {
    port,
    scene,
    root,
    card,
    writer,
    render,
    close() {
      writer.dispose();
      root.unmount();
    },
  };
}

it("reconciles the one affected card if a native setter throws after applying its prediction", () => {
  vi.useFakeTimers();
  const f = fixture();
  try {
    const set = f.port.set.bind(f.port);
    vi.spyOn(f.port, "set").mockImplementationOnce((node, key, value) => {
      set(node, key, value);
      throw Error("native setter failed after writing");
    });
    expect(() => f.writer.submit([{ node: f.card, fields: { opacity: 1 } }], f.card)).toThrow(
      "after writing",
    );
    expect(f.port.root.children[0].children[0].fields.opacity).toBe(1);
    vi.advanceTimersByTime(250);
    expect(f.port.root.children[0].children[0].fields.opacity).toBe(0.25);
    expect(f.scene.visits).toBe(1);
    expect(f.scene.lastSolves).toBe(0);
    expect(f.writer.ready()).toBe(true);
  } finally {
    f.close();
    vi.useRealTimers();
  }
});

it("validates an entire focus batch before touching a card or a covered descendant", () => {
  const f = fixture(),
    foreign = fixture();
  try {
    f.port.operations.length = 0;
    expect(
      f.writer.submit(
        [
          { node: f.card, fields: { opacity: 1 } },
          { node: foreign.card, fields: { opacity: 0 } },
        ],
        f.card,
      ),
    ).toBe(false);
    expect(f.port.operations).toEqual([]);
    f.render(true);
    f.port.operations.length = 0;
    expect(f.writer.submit([{ node: f.card, fields: { opacity: 1 } }], f.card)).toBe(false);
    expect(f.port.operations).toEqual([]);
  } finally {
    foreign.close();
    f.close();
  }
});
