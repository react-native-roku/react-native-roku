import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { Animated, Color, Value } from "./legacyAnimated";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { useAnimatedColor, useAnimatedValueXY } from "../react-native/useAnimatedValue";
import { ValueXY } from "./legacyAnimated";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

describe("Animated.Color", () => {
  it("reads a color string as four channels and as an rgba() string", () => {
    const color = new Color("#ff8000");
    expect([color.r, color.g, color.b, color.a].map((value) => value.__getValue())).toEqual([
      255, 128, 0, 1,
    ]);
    expect(color.__getValue()).toBe("rgba(255, 128, 0, 1)");
    expect(new Color({ r: 1, g: 2, b: 3, a: 0.5 }).__getValue()).toBe("rgba(1, 2, 3, 0.5)");
    expect(new Color().__getValue()).toBe("rgba(0, 0, 0, 1)");
    expect(new Color("rgba(0, 0, 255, 0.25)").a.__getValue()).toBeCloseTo(0.25, 2);
    expect(Animated.Color).toBe(Color);
  });

  it("takes Animated.Value channels and rejects colors it cannot read", () => {
    const red = new Value(10);
    expect(new Color({ r: red, g: 0, b: 0, a: 1 }).r).toBe(red);
    expect(() => new Color("not a color")).toThrow(/C06_ANIMATION_VALUE/);
    expect(() => new Color({ r: "x" as never, g: 0, b: 0, a: 1 })).toThrow(/C06_ANIMATION_VALUE/);
  });

  it("setValue, listeners and stopAnimation work on the whole color", () => {
    const color = new Color("black"),
      seen: string[] = [];
    const id = color.addListener(({ value }) => seen.push(value));
    color.setValue("#ffffff");
    expect(color.__getValue()).toBe("rgba(255, 255, 255, 1)");
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.at(-1)).toBe("rgba(255, 255, 255, 1)");
    color.removeListener(id);
    const count = seen.length;
    color.setValue("red");
    expect(seen.length).toBe(count);
    const stopped = vi.fn();
    color.stopAnimation(stopped);
    expect(stopped).toHaveBeenCalledWith("rgba(255, 0, 0, 1)");
    color.setValue("blue");
    const reset = vi.fn();
    color.resetAnimation(reset);
    // Back to the color it was created with.
    expect(reset).toHaveBeenCalledWith("rgba(0, 0, 0, 1)");
  });

  it("clamps channels when it reads them", () => {
    const color = new Color("black");
    color.r.setValue(400);
    color.g.setValue(-5);
    color.a.setValue(3);
    expect(color.__getValue()).toBe("rgba(255, 0, 0, 1)");
  });

  it("animates every channel with timing and spring, and finishes", async () => {
    const color = new Color("#000000"),
      finished = vi.fn();
    Animated.timing(color, { toValue: "#ff0000", duration: 20, useNativeDriver: false }).start(
      finished,
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(finished).toHaveBeenCalledWith({ finished: true });
    expect(color.__getValue()).toBe("rgba(255, 0, 0, 1)");
    const done = vi.fn();
    Animated.spring(color, { toValue: { r: 0, g: 0, b: 255, a: 1 }, useNativeDriver: false }).start(
      done,
    );
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect(done).toHaveBeenCalledWith({ finished: true });
    expect(color.__getValue()).toBe("rgba(0, 0, 255, 1)");
  });

  it("refuses to decay a color", () => {
    expect(() => Animated.decay(new Color("red"), { velocity: 1 })).toThrow(/C06_ANIMATION_CONFIG/);
  });
});

describe("useAnimatedValueXY and useAnimatedColor", () => {
  it("each return one object for the life of the component", () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, { text, viewport: { width: 400, height: 300 } });
    const xy: ValueXY[] = [],
      colors: Color[] = [];
    function Probe({ revision }: { revision: number }) {
      xy.push(useAnimatedValueXY({ x: revision, y: 2 }, { useNativeDriver: false }));
      colors.push(useAnimatedColor(revision === 0 ? "#00ff00" : "red", { useNativeDriver: false }));
      return null;
    }
    try {
      root.render(createElement(Probe, { revision: 0 }));
      root.flush();
      root.render(createElement(Probe, { revision: 1 }));
      root.flush();
    } finally {
      root.unmount();
    }
    expect(xy.length).toBeGreaterThan(1);
    expect(xy.every((value) => value === xy[0])).toBe(true);
    expect(colors.every((value) => value === colors[0])).toBe(true);
    expect(xy[0]).toBeInstanceOf(ValueXY);
    expect(xy[0].__getValue()).toEqual({ x: 0, y: 2 });
    expect(colors[0]).toBeInstanceOf(Color);
    expect(colors[0].__getValue()).toBe("rgba(0, 255, 0, 1)");
  });
});
