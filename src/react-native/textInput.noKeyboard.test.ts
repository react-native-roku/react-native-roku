import { createElement, createRef } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { TextInput, type NativeTextInputHandle } from "./textInput";

const warnings = developmentWarnings();

it("keeps TextInput visible when a custom host cannot provide an editor", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (value) => value.length * 8 }) },
  });
  const ref = createRef<NativeTextInputHandle>();
  const onFocus = vi.fn();
  try {
    root.render(createElement(TextInput, { ref, defaultValue: "Draft", onFocus }));
    await root.whenCommitted();
    ref.current!.focus();
    ref.current!.focus();
    expect(ref.current!.isFocused()).toBe(false);
    expect(onFocus).not.toHaveBeenCalled();
    expect([...scene.nodes.values()].some((node) => node.fields.text === "Draft")).toBe(true);
    expect(warnings.count("C07_TEXT_ENTRY")).toBe(1);
  } finally {
    root.unmount();
  }
});
