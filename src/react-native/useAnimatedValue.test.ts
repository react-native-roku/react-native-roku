import { createElement } from "react";
import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { Animated, Value } from "../animation/legacyAnimated";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Text } from "./primitives";
import { useAnimatedValue } from "./useAnimatedValue";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
const warnings = developmentWarnings();

it("returns one Animated.Value across renders and ignores later initial values", async () => {
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, { text, viewport: { width: 800, height: 600 } }),
    seen: Value[] = [];
  function Probe({ initial }: { initial: number }) {
    seen.push(useAnimatedValue(initial, { useNativeDriver: true }));
    return createElement(Text, {}, "probe");
  }
  try {
    root.render(createElement(Probe, { initial: 3 }));
    await root.whenCommitted();
    seen[0].setValue(8);
    root.render(createElement(Probe, { initial: 99 }));
    await root.whenCommitted();
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every((value) => value === seen[0])).toBe(true);
    expect(seen[0]).toBeInstanceOf(Animated.Value);
    expect(seen[0].__getValue()).toBe(8);
    expect(warnings.count("RNR_JS_ANIMATION_DRIVER")).toBe(1);
  } finally {
    root.unmount();
  }
});

it("starts at the initial value", () => {
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, { text, viewport: { width: 800, height: 600 } });
  let value: Value | undefined;
  function Probe() {
    value = useAnimatedValue(5);
    return null;
  }
  try {
    root.render(createElement(Probe));
    root.flush();
    expect(value?.__getValue()).toBe(5);
  } finally {
    root.unmount();
  }
});
