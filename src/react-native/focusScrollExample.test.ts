/// <reference types="vite/client" />
import { createElement, type ComponentType } from "react";
import { expect, it } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { recordingRasters } from "./incrementalCommit.fixture";
import { NativeInput } from "./NativeInput";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
/** The text provider of a device host, so the root keeps its field plan between
 * commits and a covered screen can stay as it was. */
const textProvider = (scene: RecordingSceneGraph) => ({
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  fontAsset: () => "fixture:/regular.ttf",
  preparedFieldFont: () => scene.root,
  readRetainedFontLineHeight: () => 20,
});
const settleRoot = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 6; index++) {
    await root.whenCommitted();
    root.flush();
  }
};

/** Mounts an element in a native root over a recording scene, with helpers to read
 * what is shown and to press controls the way the remote does. */
async function mount(
  element: () => ReturnType<typeof createElement> | Promise<ReturnType<typeof createElement>>,
) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    errors: Error[] = [];
  const rasters = recordingRasters();
  const root = createNativeRoot(scene, {
    input,

    viewport: { width: 800, height: 600 },
    graphics: { effects: true, composedMasks: true },
    textRaster: rasters.provider,
    text: textProvider(scene),
    onError: (error: Error) => {
      errors.push(error);
    },
  });
  root.render((await element()) as never);
  const settle = () => settleRoot(root);
  await settle();
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  const visible = (id: string) => {
    if (!node(id)) return false;
    for (let entry = node(id)?.parent; entry; entry = entry.parent)
      if (entry.fields.visible === false) return false;
    return true;
  };
  const focusable = (id: string) => visible(id) && node(id)?.fields.focusable === true;
  /** The device reports the control as focused, then Select goes down and up. */
  const press = async (id: string) => {
    input.observeFocus(id, true);
    await settle();
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "up" });
    await settle();
  };
  return {
    input,
    errors,
    node,
    focusable,
    press,
    settle,
    unmount() {
      root.unmount();
      input.dispose();
    },
  };
}

const [load] = Object.values(
  import.meta.glob<{ default: ComponentType }>("../../examples/focus-scroll/App.tsx"),
);

it("keeps shelf, grid and variable-height virtualized list targets visible with standard props", async () => {
  const app = await mount(async () => createElement((await load()).default));
  try {
    const offset = (axis: 0 | 1) =>
      -(app.node("viewport")!.children[0].fields.translation as number[])[axis];
    const focus = async (id: string) => {
      expect(app.focusable(id), id).toBe(true);
      app.input.observeFocus(id, true);
      await app.settle();
    };
    await focus("shelf-0");
    await focus("shelf-4");
    expect(offset(0)).toBe(300);
    await app.press("shelf-4");
    expect(app.errors.map((error) => error.message)).toEqual([]);
    expect(app.node("shelf-4")).toBeUndefined();
    await focus("grid-0");
    await focus("grid-1");
    for (const index of [4, 7, 10]) {
      await focus(`grid-${index}`);
      const top = Math.floor(index / 3) * 80 - offset(1);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top + 80).toBeLessThanOrEqual(160);
    }
    expect(offset(1)).toBe(160);
    await app.press("grid-10");
    await focus("list-0");
    expect(app.node("list-79")).toBeUndefined();
    for (let i = 1; i <= 14; i++) {
      await focus(`list-${i}`);
      const top = Math.floor(i / 2) * 120 + (i % 2 ? 50 : 0) - offset(1);
      expect(top).toBeGreaterThanOrEqual(8);
      expect(top + (i % 2 ? 70 : 50)).toBeLessThanOrEqual(132);
    }
    expect(offset(1)).toBe(758);
    expect(app.errors).toEqual([]);
  } finally {
    app.unmount();
  }
});
