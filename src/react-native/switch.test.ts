import { createElement, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Switch, type SwitchChangeEvent, type SwitchProps } from "./switch";
import { developmentWarnings } from "../host/degrade.fixture";

const warnings = developmentWarnings();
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
const select = (input: NativeInput) => {
  input.dispatch({ key: "select", phase: "down" });
  input.dispatch({ key: "select", phase: "up" });
};
const rectangles = (scene: RecordingSceneGraph) =>
  all(scene.root).filter((node) => node.type === "rectangle");
/** The four focus-ring edges come first; the track and thumb are last. */
const ring = (scene: RecordingSceneGraph) =>
  rectangles(scene)
    .slice(0, -2)
    .map((node) => node.fields.color);
const surfaces = (scene: RecordingSceneGraph) =>
  rectangles(scene)
    .slice(-2)
    .map((node) => node.fields.color);

describe("Switch", () => {
  it("continues both controlled switch notifications after callback faults", async () => {
    const { scene, input, root } = setup();
    const calls: string[] = [];
    const failure = new Error("switch callback failed");
    function Harness() {
      const [value, setValue] = useState(false);
      return createElement(Switch, {
        value,
        onChange({ nativeEvent }) {
          calls.push("change " + nativeEvent.value);
          if (calls.length === 1) throw failure;
          if (calls.length === 3) return Promise.reject(failure);
        },
        onValueChange(next) {
          calls.push("value " + next);
          setValue(next);
          if (calls.length === 2) return Promise.reject(failure);
        },
      });
    }
    try {
      root.render(createElement(Harness));
      await root.whenCommitted();
      const [control] = focusables(scene);
      scene.emit(control, "focusedChild", control.fields.id);
      await root.whenCommitted();
      for (let cycle = 0; cycle < 3; cycle++) {
        select(input);
        await root.whenCommitted();
      }
      expect(calls).toEqual([
        "change true",
        "value true",
        "change false",
        "value false",
        "change true",
        "value true",
      ]);
      expect(warnings.count("C07_SWITCH_CALLBACK")).toBe(1);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("toggles on Select, reports the new value and the change event, and shows focus", async () => {
    const { scene, input, root } = setup(),
      calls: string[] = [],
      onChange = vi.fn((event: SwitchChangeEvent) =>
        calls.push(`change:${event.nativeEvent.value}`),
      ),
      onValueChange = vi.fn((value: boolean) => calls.push(`value:${value}`));
    function Harness() {
      const [value, setValue] = useState(false);
      return createElement(Switch, {
        value,
        onChange,
        onValueChange: (next: boolean) => {
          onValueChange(next);
          setValue(next);
        },
        hasTVPreferredFocus: true,
        testID: "wifi",
      });
    }
    try {
      root.render(createElement(Harness));
      await root.whenCommitted();
      await Promise.resolve();
      const [control] = focusables(scene);
      expect(control.fields.focusable).toBe(true);
      expect(control.fields.gainFocus).toBe(true);
      const off = surfaces(scene);
      expect(ring(scene)).toEqual(Array(4).fill("0x00000000"));
      scene.emit(control, "focusedChild", control.fields.id);
      await root.whenCommitted();
      expect(ring(scene)).toEqual(Array(4).fill("0xFFFFFFFF"));
      const focusedBefore = JSON.stringify(scene.snapshot());
      select(input);
      await root.whenCommitted();
      expect(calls).toEqual(["change:true", "value:true"]);
      expect(onChange.mock.calls[0][0].nativeEvent.value).toBe(true);
      expect(surfaces(scene)).not.toEqual(off);
      expect(JSON.stringify(scene.snapshot())).not.toBe(focusedBefore);
      select(input);
      await root.whenCommitted();
      expect(calls.slice(2)).toEqual(["change:false", "value:false"]);
      expect(surfaces(scene)).toEqual(off);
    } finally {
      root.unmount();
      input.dispose();
    }
    expect(scene.nodes.size).toBe(1);
  });

  it("is controlled: a value that the app does not update stays put", async () => {
    const { scene, input, root } = setup(),
      onValueChange = vi.fn();
    try {
      root.render(createElement(Switch, { value: true, onValueChange }));
      await root.whenCommitted();
      const [control] = focusables(scene);
      scene.emit(control, "focusedChild", control.fields.id);
      await root.whenCommitted();
      const before = JSON.stringify(scene.snapshot());
      select(input);
      await root.whenCommitted();
      expect(onValueChange).toHaveBeenCalledWith(false);
      expect(JSON.stringify(scene.snapshot())).toBe(before);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("uses the track and thumb colors for each value, with ios_backgroundColor as the off fallback", async () => {
    const { scene, input, root } = setup();
    const colors = async (props: SwitchProps) => {
      root.render(createElement(Switch, props));
      await root.whenCommitted();
      return surfaces(scene);
    };
    try {
      const [onTrack, onThumb] = (await colors({
        value: true,
        trackColor: { false: "#111111", true: "#00ff00" },
        thumbColor: "#ff0000",
      })) as string[];
      expect(onTrack).toMatch(/00FF00FF/i);
      expect(onThumb).toMatch(/FF0000FF/i);
      const [offTrack] = (await colors({
        value: false,
        trackColor: { false: "#111111", true: "#00ff00" },
        ios_backgroundColor: "#222222",
      })) as string[];
      expect(offTrack).toMatch(/111111FF/);
      const [fallback] = (await colors({
        value: false,
        ios_backgroundColor: "#222222",
      })) as string[];
      expect(fallback).toMatch(/222222FF/);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("does not become focusable or change when disabled", async () => {
    const { scene, input, root } = setup(),
      onValueChange = vi.fn(),
      onChange = vi.fn();
    try {
      root.render(createElement(Switch, { value: false, disabled: true, onValueChange, onChange }));
      await root.whenCommitted();
      const [control] = focusables(scene);
      expect(control.fields.focusable).toBe(false);
      scene.emit(control, "focusedChild", control.fields.id);
      select(input);
      expect(onValueChange).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("publishes the switch role with its checked state", async () => {
    const { input, root } = setup();
    let host!: NativeHostContextValue;
    const Probe = () => {
      host = useNativeHost();
      return null;
    };
    try {
      root.render(
        createElement(
          "group",
          {},
          createElement(Probe),
          createElement(Switch, { value: true, accessibilityLabel: "Wi-Fi", nativeID: "wifi" }),
        ),
      );
      await root.whenCommitted();
      expect(host.placement("wifi")?.accessibility).toMatchObject({
        role: "switch",
        label: "Wi-Fi",
        state: { checked: true },
      });
      root.render(
        createElement(
          "group",
          {},
          createElement(Probe),
          createElement(Switch, { value: false, disabled: true, nativeID: "wifi" }),
        ),
      );
      await root.whenCommitted();
      expect(host.placement("wifi")?.accessibility).toMatchObject({
        role: "switch",
        state: { checked: false, disabled: true },
      });
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("renders only square surfaces, so it works without the rounded-corner effect", async () => {
    const { scene, input, root } = setup();
    try {
      root.render(createElement(Switch, { value: true }));
      await root.whenCommitted();
      expect(all(scene.root).some((node) => node.type === "effect")).toBe(false);
    } finally {
      root.unmount();
      input.dispose();
    }
  });
});
