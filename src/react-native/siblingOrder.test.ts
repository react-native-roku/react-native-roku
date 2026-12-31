import { createElement as h } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { View } from "./primitives";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) };

it("keeps the largest ordered group of keyed siblings in place across edits", async () => {
  const input = new NativeInput();
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 640, height: 360 } });
  const render = async (ids: string, raised?: string) => {
    const start = scene.operations.length;
    root.render(
      h(
        View,
        { nativeID: "parent" },
        [...ids].map((id) =>
          h(View, {
            key: id,
            nativeID: id,
            style: { width: 8, height: 8, zIndex: id === raised ? 1 : 0 },
          }),
        ),
      ),
    );
    await root.whenCommitted();
    return scene.operations.slice(start).filter((op) => op.operation === "insert").length;
  };
  try {
    await render("abcdef");
    const parent = [...scene.nodes.values()].find((node) => node.fields.id === "parent")!;
    const original = new Map(parent.children.map((node) => [node.fields.id, node]));
    const check = (ids: string) => {
      expect(parent.children.map((node) => node.fields.id)).toEqual([...ids]);
      for (const node of parent.children) {
        if (original.has(node.fields.id)) expect(node).toBe(original.get(node.fields.id));
      }
    };
    check("abcdef");
    expect(await render("bcdefa")).toBe(1);
    check("bcdefa");
    expect(await render("abcdef")).toBe(1);
    check("abcdef");
    expect(await render("abcdef", "a")).toBe(1);
    check("bcdefa");
    // Drop d, mount x and y, and move the two leading siblings past e, f and a.
    expect(await render("exfabcy")).toBe(4);
    check("exfabcy");
    expect(await render("exfabcy")).toBe(0);
    check("exfabcy");
  } finally {
    root.unmount();
    input.dispose();
  }
});
