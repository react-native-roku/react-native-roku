import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { Animated } from "./legacyAnimated";

const warnings = developmentWarnings();

it("uses one warning for native-driver value, animation and event requests", () => {
  const value = new Animated.Value(1, { useNativeDriver: true });
  const xy = new Animated.ValueXY({ x: 2, y: 3 }, { useNativeDriver: true });
  expect(xy.__getValue()).toEqual({ x: 2, y: 3 });
  const color = new Animated.Color("red", { useNativeDriver: true });
  expect(color.__getValue()).toBe("rgba(255, 0, 0, 1)");
  const animation = Animated.timing(value, { toValue: 2, useNativeDriver: true });
  animation.start();
  animation.stop();
  const event = new Animated.Event([{ nativeEvent: { value } }], { useNativeDriver: true });
  event.__getHandler()({ nativeEvent: { value: 5 } });
  expect(event.__isNative).toBe(false);
  expect(value.__getValue()).toBe(5);
  expect(warnings.count("RNR_JS_ANIMATION_DRIVER")).toBe(1);
});

it("is silent in production even when a native-driver animation starts", () => {
  vi.stubGlobal("__DEV__", false);
  const animation = Animated.timing(new Animated.Value(1), { toValue: 2, useNativeDriver: true });
  animation.start();
  animation.stop();
  expect(warnings.all()).toEqual([]);
});
