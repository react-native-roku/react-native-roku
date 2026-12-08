import { createElement, createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Button } from "./button";
import type { NativeViewHandle } from "./nativeViewHandle";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
const all = (node: RecordedSceneNode): RecordedSceneNode[] => [node, ...node.children.flatMap(all)];
const setup = () => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  return { scene, input, root };
};
const focusables = (scene: RecordingSceneGraph) =>
  all(scene.root).filter((node) => node.type === "group" && "focusable" in node.fields);

describe("Button", () => {
  it("shows its title, takes initial focus, activates on select and shows focus", async () => {
    const { scene, input, root } = setup(),
      onPress = vi.fn();
    try {
      root.render(createElement(Button, { title: "Play", onPress, hasTVPreferredFocus: true }));
      await root.whenCommitted();
      await Promise.resolve();
      const [button] = focusables(scene);
      expect(button.fields.focusable).toBe(true);
      expect(button.fields.gainFocus).toBe(true);
      expect(all(scene.root).some((node) => node.fields.text === "Play")).toBe(true);
      const before = JSON.stringify(scene.snapshot());
      scene.emit(button, "focusedChild", button.fields.id);
      await root.whenCommitted();
      expect(JSON.stringify(scene.snapshot())).not.toBe(before);
      input.dispatch({ key: "select", phase: "down" });
      input.dispatch({ key: "select", phase: "up" });
      expect(onPress).toHaveBeenCalledTimes(1);
    } finally {
      root.unmount();
      input.dispose();
    }
    expect(scene.nodes.size).toBe(1);
  });

  it("does not become focusable or activate when disabled", async () => {
    const { scene, input, root } = setup(),
      onPress = vi.fn();
    try {
      root.render(createElement(Button, { title: "Off", onPress, disabled: true }));
      await root.whenCommitted();
      const [button] = focusables(scene);
      expect(button.fields.focusable).toBe(false);
      scene.emit(button, "focusedChild", button.fields.id);
      input.dispatch({ key: "select", phase: "down" });
      input.dispatch({ key: "select", phase: "up" });
      expect(onPress).not.toHaveBeenCalled();
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("forwards its ref and rejects a non-string title", async () => {
    const { root, input } = setup(),
      ref = createRef<NativeViewHandle>();
    try {
      root.render(createElement(Button, { title: "Ref", ref }));
      await root.whenCommitted();
      expect(ref.current).toBeTruthy();
      expect(() =>
        root.runSync(() => root.render(createElement(Button, { title: 1 as never }))),
      ).toThrow(/C03_BUTTON_TITLE/);
    } finally {
      root.unmount();
      input.dispose();
    }
  });
});
