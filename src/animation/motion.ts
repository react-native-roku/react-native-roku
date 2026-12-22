/** Frame scheduling, timing curves and reactive values shared by native views and libraries. */
import { useMemo, useLayoutEffect, useSyncExternalStore } from "react";
import { RokuHostError } from "../scene/sceneGraph.types";
import {
  collectValues,
  makeMutable,
  type Animation,
  type Animatable,
  type MutableValue,
} from "./sharedValue";
export { animationClock, type AnimationClock } from "./clock";
export {
  collectValues,
  isAnimation,
  makeMutable,
  type Animation,
  type Animatable,
  type MutableValue,
  type SharedValue,
} from "./sharedValue";

type EasingFunction = (value: number) => number;
function bezier(x1: number, y1: number, x2: number, y2: number): EasingFunction {
  if (![x1, y1, x2, y2].every(Number.isFinite) || x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1)
    throw new RokuHostError(
      "C06_EASING",
      "Bezier control points require finite values and x within [0,1]",
    );
  const sample = (t: number, a: number, b: number) =>
    3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  return (value: number) => {
    if (value <= 0 || value >= 1) return Math.max(0, Math.min(1, value));
    let low = 0,
      high = 1;
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2;
      if (sample(middle, x1, x2) < value) low = middle;
      else high = middle;
    }
    return sample((low + high) / 2, y1, y2);
  };
}
const easeCurve = bezier(0.42, 0, 1, 1);
export const Easing = Object.freeze({
  step0: (value: number) => (value > 0 ? 1 : 0),
  step1: (value: number) => (value >= 1 ? 1 : 0),
  linear: (value: number) => value,
  ease: easeCurve,
  quad: (value: number) => value * value,
  cubic: (value: number) => value * value * value,
  poly: (n: number) => (value: number) => Math.pow(value, n),
  sin: (value: number) => 1 - Math.cos((value * Math.PI) / 2),
  circle: (value: number) => 1 - Math.sqrt(1 - value * value),
  exp: (value: number) => Math.pow(2, 10 * (value - 1)),
  elastic:
    (bounciness = 1) =>
    (value: number) =>
      1 - Math.pow(Math.cos((value * Math.PI) / 2), 3) * Math.cos(value * bounciness * Math.PI),
  back:
    (overshoot = 1.70158) =>
    (value: number) =>
      value * value * ((overshoot + 1) * value - overshoot),
  bounce(value: number) {
    if (value < 1 / 2.75) return 7.5625 * value * value;
    if (value < 2 / 2.75) {
      const t = value - 1.5 / 2.75;
      return 7.5625 * t * t + 0.75;
    }
    if (value < 2.5 / 2.75) {
      const t = value - 2.25 / 2.75;
      return 7.5625 * t * t + 0.9375;
    }
    const t = value - 2.625 / 2.75;
    return 7.5625 * t * t + 0.984375;
  },
  bezier,
  in: (easing: EasingFunction) => easing,
  out: (easing: EasingFunction) => (value: number) => 1 - easing(1 - value),
  inOut: (easing: EasingFunction) => (value: number) =>
    value < 0.5 ? easing(value * 2) / 2 : 1 - easing((1 - value) * 2) / 2,
});
export function withTiming(
  to: Animatable,
  options: {
    duration?: number;
    easing?: (value: number) => number;
    reduceMotion?: unknown;
  } = {},
  callback?: (finished: boolean, current: Animatable) => void,
): Animation {
  const duration = options.duration ?? 300;
  if (!Number.isFinite(duration) || duration < 0)
    throw new RokuHostError("C06_DURATION", "Animation duration must be finite and nonnegative");
  return {
    kind: "timing",
    to,
    duration,
    easing: options.easing ?? Easing.inOut(Easing.quad),
    callback,
  };
}
export function withDelay(duration: number, animation: Animation): Animation {
  if (!Number.isFinite(duration) || duration < 0)
    throw new RokuHostError("C06_DURATION", "Animation delay must be finite and nonnegative");
  return { kind: "delay", duration, animation };
}
export function withSequence(...animations: Animation[]): Animation {
  return { kind: "sequence", animations };
}
export function withRepeat(
  animation: Animation,
  count = 2,
  reverse = false,
  callback?: (finished: boolean) => void,
): Animation {
  if (!Number.isInteger(count))
    throw new RokuHostError("C06_ANIMATION_REPEAT", "Repetition count must be an integer");
  return { kind: "repeat", animation, count, reverse, callback };
}
export function useSharedValue<T>(initial: T): MutableValue<T> {
  const value = useMemo(() => makeMutable(initial), []);
  useLayoutEffect(() => () => value.cancel(), [value]);
  return value;
}
export function useReactive<T>(updater: () => T): T {
  const evaluation = collectValues(updater),
    dependencies = [...evaluation.dependencies];
  const subscribe = (callback: () => void) => {
    const releases = dependencies.map((value) => value.subscribe(callback));
    return () => releases.forEach((release) => release());
  };
  useSyncExternalStore(subscribe, () => dependencies.map((value) => value.version).join(":"));
  return evaluation.value;
}
