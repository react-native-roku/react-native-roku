import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { Animated, Easing, Value } from "./legacyAnimated";
import { createInterpolation } from "./interpolation";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

describe("numeric interpolation", () => {
  it("maps piecewise ranges with easing and per-side extrapolation", () => {
    const map = createInterpolation({
      inputRange: [0, 1, 2],
      outputRange: [0, 10, 40],
      easing: Easing.quad,
    });
    expect(map(0.5)).toBeCloseTo(2.5);
    expect(map(1.5)).toBeCloseTo(17.5);
    // Easing is applied to the extended input too, as upstream does.
    expect(map(-1)).toBeCloseTo(10);
    const clamped = createInterpolation({
      inputRange: [0, 1],
      outputRange: [10, 20],
      extrapolateLeft: "clamp",
      extrapolateRight: "identity",
    });
    expect(clamped(-5)).toBe(10);
    expect(clamped(7)).toBe(7);
    expect(clamped(0.5)).toBe(15);
    expect(createInterpolation({ inputRange: [0, 1], outputRange: [2, 4] })(2)).toBe(6);
    expect(
      createInterpolation({ inputRange: [0, 1], outputRange: [2, 4], extrapolate: "clamp" })(9),
    ).toBe(4);
  });

  it("allows repeated input points as a step, like upstream", () => {
    const map = createInterpolation({ inputRange: [0, 1, 1, 2], outputRange: [0, 10, 20, 30] });
    expect(map(0.5)).toBe(5);
    expect(map(1.5)).toBe(25);
  });

  it("rejects invalid ranges", () => {
    expect(() => createInterpolation({ inputRange: [0], outputRange: [1] })).toThrow(
      /C06_INTERPOLATE/,
    );
    expect(() => createInterpolation({ inputRange: [0, 1], outputRange: [1, 2, 3] })).toThrow(
      /same length/,
    );
    expect(() => createInterpolation({ inputRange: [1, 0], outputRange: [1, 2] })).toThrow(
      /non-decreasing/,
    );
  });
});

describe("string and color interpolation", () => {
  it("interpolates angles and other numeric units", () => {
    const angle = createInterpolation({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
    expect(angle(0)).toBe("0deg");
    expect(angle(0.25)).toBe("90deg");
    expect(angle(1)).toBe("360deg");
    expect(angle(2)).toBe("720deg");
    expect(
      createInterpolation({
        inputRange: [0, 1],
        outputRange: ["0deg", "360deg"],
        extrapolate: "clamp",
      })(2),
    ).toBe("360deg");
    const size = createInterpolation({
      inputRange: [0, 1, 2],
      outputRange: ["0px 10%", "10px 20%", "30px 20%"],
    });
    expect(size(0.5)).toBe("5px 15%");
    expect(size(1.5)).toBe("20px 20%");
    expect(angle(1e-9)).toBe("0deg");
  });

  it("interpolates rgba, hex and named colors into rgba strings", () => {
    const rgba = createInterpolation({
      inputRange: [0, 1],
      outputRange: ["rgba(255, 0, 0, 1)", "rgba(0, 0, 255, 0.5)"],
    });
    expect(rgba(0)).toBe("rgba(255, 0, 0, 1)");
    // Alpha is stored in eighths of a percent (128/255), as in React Native.
    expect(rgba(1)).toBe("rgba(0, 0, 255, 0.502)");
    expect(rgba(0.5)).toBe("rgba(128, 0, 128, 0.751)");
    const hex = createInterpolation({ inputRange: [0, 1], outputRange: ["#ff0000", "#0000ff"] });
    expect(hex(0)).toBe("rgba(255, 0, 0, 1)");
    expect(hex(0.5)).toBe("rgba(128, 0, 128, 1)");
    const named = createInterpolation({ inputRange: [0, 1], outputRange: ["black", "white"] });
    expect(named(1)).toBe("rgba(255, 255, 255, 1)");
    expect(named(0.5)).toBe("rgba(128, 128, 128, 1)");
  });

  it("rejects mismatched shapes", () => {
    const range =
      (...outputRange: string[]) =>
      () =>
        createInterpolation({ inputRange: [0, 1], outputRange });
    expect(range("0deg", "10px")).toThrow(/non-numeric/);
    expect(range("0deg", "red")).toThrow(/color or a string/);
    expect(range("0 0", "1")).toThrow(/same number of parts/);
    expect(range("none", "all")).toThrow(/numeric/);
  });
});

describe("Animated.Value.interpolate", () => {
  it("reads the live value, including its offset, and rejects non-number input", () => {
    const value = new Value(0),
      angle = value.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "90deg"] }),
      double = value.interpolate({ inputRange: [0, 1], outputRange: [0, 2] });
    value.setValue(0.5);
    value.setOffset(0.25);
    expect(angle.__getValue()).toBe("67.5deg");
    expect(double.__getValue()).toBe(1.5);
    expect(() =>
      angle.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }).__getValue(),
    ).toThrow(/not a number/);
  });

  it("drives rotation and color styles on a rendered Animated.View", async () => {
    const scene = new RecordingSceneGraph(),
      value = new Value(0),
      root = createNativeRoot(scene, {
        viewport: { width: 800, height: 600 },
        text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
      });
    root.render(
      createElement(Animated.View, {
        style: {
          width: 100,
          height: 50,
          backgroundColor: value.interpolate({
            inputRange: [0, 1],
            outputRange: ["rgba(255, 0, 0, 1)", "rgba(0, 0, 255, 1)"],
          }),
          transform: [
            { rotate: value.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] }) },
          ],
        },
      }),
    );
    await root.whenCommitted();
    expect(scene.root.children[0].fields.rotation).toBeCloseTo(0);
    root.runSync(() => value.setValue(0.5));
    await root.whenCommitted();
    expect(scene.root.children[0].fields.rotation).toBeCloseTo(-Math.PI / 2);
    root.unmount();
  });
});

describe("listening to derived Animated values", () => {
  it("forwards listeners of interpolations and arithmetic nodes to their sources", () => {
    const progress = new Animated.Value(0);
    const opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
    const sum = Animated.add(opacity, 1);
    const seen: number[] = [];
    const id = opacity.addListener(({ value }) => seen.push(value));
    const total = sum.addListener(({ value }) => seen.push(value));
    progress.setValue(0.25);
    expect(seen).toEqual([0.75, 1.75]);
    opacity.removeListener(id);
    sum.removeListener(total);
    progress.setValue(1);
    expect(seen).toEqual([0.75, 1.75]);
  });
});
