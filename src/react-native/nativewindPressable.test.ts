import { createElement } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { withPressableStyleCallbacks } from "./nativewindPressable";
import { Pressable } from "./primitives";

const warnings = developmentWarnings();
const InteropPressable = withPressableStyleCallbacks(Pressable);

it("forwards rejected NativeWind focus and press callbacks to the native boundaries", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 320, height: 240 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  const onPress = vi.fn();
  const styles: Array<[boolean, boolean]> = [];
  const fail = vi.fn().mockRejectedValue(new Error("NativeWind observer rejected"));
  try {
    root.render(
      createElement(InteropPressable, {
        nativeID: "wind-control",
        style({ focused, pressed }) {
          styles.push([focused, pressed]);
          return { width: 100, height: 40 };
        },
        onFocus: fail,
        onBlur: fail,
        onPressIn: fail,
        onPressOut: fail,
        onPress,
      }),
    );
    await root.whenCommitted();
    input.observeFocus("wind-control", true);
    await root.whenCommitted();
    input.dispatch({ key: "select", phase: "down" });
    await root.whenCommitted();
    input.dispatch({ key: "select", phase: "up" });
    await root.whenCommitted();
    input.observeFocus("wind-control", false);
    await root.whenCommitted();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fail).toHaveBeenCalledTimes(4);
    expect(onPress).toHaveBeenCalledOnce();
    expect(styles).toContainEqual([true, true]);
    expect(styles.at(-1)).toEqual([false, false]);
    expect(warnings.count("C07_FOCUS_CALLBACK")).toBe(1);
    expect(warnings.count("C07_PRESS_CALLBACK")).toBe(1);
  } finally {
    root.unmount();
    input.dispose();
  }
});
