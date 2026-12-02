import { createElement, createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput, type NativeRemoteKey } from "./NativeInput";
import Slider, { type SliderProps, type SliderRef } from "./slider";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) };
const nodes = (node: RecordedSceneNode): RecordedSceneNode[] => [
  node,
  ...node.children.flatMap(nodes),
];
const warnings = developmentWarnings();

function fixture(withInput: boolean) {
  const scene = new RecordingSceneGraph();
  const input = withInput ? new NativeInput() : undefined;
  const root = createNativeRoot(scene, { text, viewport: { width: 800, height: 600 }, input });
  const ref = createRef<SliderRef>();
  const render = async (props: SliderProps) => {
    root.render(createElement(Slider, { nativeID: "volume", ...props, ref }));
    await root.whenCommitted();
  };
  const focus = async (active: boolean) => {
    const control = nodes(scene.root).find((node) => node.fields.id === "volume");
    expect(control).toBeDefined();
    scene.emit(control!, "focusedChild", active ? "volume" : "");
    await root.whenCommitted();
  };
  const key = async (key: NativeRemoteKey) => {
    const handled = input?.dispatch({ key, phase: "down" });
    input?.dispatch({ key, phase: "up" });
    await root.whenCommitted();
    return handled;
  };
  return {
    scene,
    input,
    ref,
    render,
    focus,
    key,
    root,
    close() {
      root.unmount();
      input?.dispose();
    },
  };
}

describe("Roku community slider", () => {
  it("consumes only the adjustment axis while editing and commits the bounded value on Back", async () => {
    const f = fixture(true);
    const onSlidingStart = vi.fn(),
      onValueChange = vi.fn(),
      onSlidingComplete = vi.fn();
    const appBack = vi.fn(() => true);
    f.input!.addBackHandler(appBack);
    try {
      await f.render({
        value: 2,
        step: 2,
        maximumValue: 10,
        upperLimit: 7,
        onSlidingStart,
        onValueChange,
        onSlidingComplete,
      });
      await f.focus(true);
      await f.key("right");
      expect(onValueChange).not.toHaveBeenCalled();
      await f.key("select");
      expect(onSlidingStart.mock.calls).toEqual([[2]]);
      expect(await f.key("right")).toBe(true);
      expect(await f.key("right")).toBe(true);
      expect(await f.key("right")).toBe(true);
      expect(await f.key("right")).toBe(true);
      expect(onValueChange.mock.calls).toEqual([[4], [6], [7]]);
      await f.key("up");
      expect(onValueChange).toHaveBeenCalledTimes(3);
      expect(await f.key("back")).toBe(true);
      expect(onSlidingComplete.mock.calls).toEqual([[7]]);
      expect(appBack).not.toHaveBeenCalled();
      await f.key("back");
      expect(appBack).toHaveBeenCalledTimes(1);
      await f.key("left");
      expect(onValueChange).toHaveBeenCalledTimes(3);
    } finally {
      f.close();
    }
  });

  it("handles inverted vertical input and updates through the ref without emitting a change", async () => {
    const f = fixture(true);
    const onValueChange = vi.fn(),
      onSlidingComplete = vi.fn(),
      onSlidingStart = vi.fn();
    const props = {
      value: 4,
      maximumValue: 8,
      step: 1,
      vertical: true,
      inverted: true,
      onValueChange,
      onSlidingComplete,
      onSlidingStart,
    };
    try {
      await f.render(props);
      await f.focus(true);
      f.root.runSync(() => f.ref.current?.updateValue(6));
      await f.root.whenCommitted();
      expect(onValueChange).not.toHaveBeenCalled();
      await f.key("select");
      expect(onSlidingStart.mock.calls).toEqual([[6]]);
      await f.key("up");
      await f.key("right");
      expect(onValueChange.mock.calls).toEqual([[5]]);
      await f.focus(false);
      expect(onSlidingComplete.mock.calls).toEqual([[5]]);
      await f.render({ ...props, value: 3 });
      await f.focus(true);
      await f.key("select");
      expect(onSlidingStart.mock.calls).toEqual([[6], [3]]);
      await f.key("select");
      expect(onSlidingComplete.mock.calls).toEqual([[5], [3]]);
    } finally {
      f.close();
    }
  });

  it("draws the track and thumb in a render-only host and warns once for unsupported touch options", async () => {
    const f = fixture(false);
    try {
      const props = {
        value: 0.5,
        disabled: true,
        tapToSeek: true,
        minimumTrackTintColor: "red",
        maximumTrackTintColor: "green",
        thumbTintColor: "blue",
      };
      await f.render(props);
      await f.render(props);
      const colors = nodes(f.scene.root).map((node) => String(node.fields.color));
      expect(colors).toEqual(expect.arrayContaining(["0xFF0000FF", "0x008000FF", "0x0000FFFF"]));
      expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    } finally {
      f.close();
    }
  });
});
