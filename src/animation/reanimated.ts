import {
  createElement,
  forwardRef,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentType,
} from "react";
import { View, Text } from "../react-native/primitives";
import { Image } from "../react-native/image";
import { ScrollView } from "../react-native/scrollView";
import { styleComponent } from "../react-native/styleInterop";
import { createDerivedMapper } from "./derivedValue";
import { degraded } from "../host/degrade";
import { rokuColor } from "../react-native/styleSheet";
import { RokuHostError } from "../scene/sceneGraph.types";
import { animationClock } from "./clock";
import {
  collectValues,
  makeMutable,
  type Animation,
  type Animatable,
  type MutableValue,
  type SharedValue,
} from "./sharedValue";
export { makeMutable };
export type { SharedValue };
// Work "on the UI thread" runs on the one JavaScript runtime, a turn later.
export {
  createWorkletRuntime,
  executeOnUIRuntimeSync,
  isWorkletFunction,
  makeShareableCloneRecursive,
  runOnJS,
  runOnRuntime,
  runOnUI,
} from "./worklets";
export type { WorkletRuntime } from "./worklets";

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
/** The spring Reanimated 4 uses when no configuration is given (it settles in about 550 ms). */
export const GentleSpringConfig = Object.freeze({ damping: 120, mass: 4, stiffness: 900 });
export const GentleSpringConfigWithDuration = Object.freeze({ duration: 550, dampingRatio: 1 });
export const Reanimated3DefaultSpringConfig = Object.freeze({ damping: 10, mass: 1, stiffness: 100 });
export const WigglySpringConfig = Object.freeze({ damping: 90, mass: 4, stiffness: 900 });
export const SnappySpringConfig = Object.freeze({
  damping: 110,
  mass: 4,
  stiffness: 900,
  overshootClamping: true,
});
export type WithSpringConfig = {
  damping?: number;
  mass?: number;
  stiffness?: number;
  /** How long the spring takes to settle, in milliseconds (with `dampingRatio`). */
  duration?: number;
  dampingRatio?: number;
  velocity?: number;
  overshootClamping?: boolean;
  restDisplacementThreshold?: number;
  restSpeedThreshold?: number;
  energyThreshold?: number;
  clamp?: unknown;
  reduceMotion?: unknown;
};
/**
 * A spring toward `to`. With `duration` or `dampingRatio` the spring is sized to
 * settle in about that long (the way Reanimated 4 does by default); otherwise
 * `mass`, `stiffness` and `damping` apply directly. The motion is the closed form
 * damped spring the `Animated.spring` adapter uses, so the timing is close to
 * Reanimated's but not identical.
 */
export function withSpring(
  to: number,
  config: WithSpringConfig = {},
  callback?: (finished: boolean, current: Animatable) => void,
): Animation {
  const byDuration = !!(config.duration || config.dampingRatio);
  let { mass, stiffness, damping } = { ...GentleSpringConfig, ...config } as Required<
    Pick<WithSpringConfig, "mass" | "stiffness" | "damping">
  >;
  if (byDuration) {
    const ratio = config.dampingRatio ?? GentleSpringConfigWithDuration.dampingRatio,
      seconds = (config.duration ?? GentleSpringConfigWithDuration.duration) / 1000;
    mass = config.mass ?? GentleSpringConfig.mass;
    if (!(seconds > 0) || !(ratio > 0)) return withTiming(to, { duration: 0 }, callback);
    // Reaching 0.1% of the distance takes ln(1000) / (ratio * natural frequency).
    const omega = Math.log(1000) / (ratio * seconds * 0.84);
    stiffness = mass * omega * omega;
    damping = 2 * ratio * Math.sqrt(stiffness * mass);
  }
  if (![mass, stiffness, damping].every((value) => Number.isFinite(value) && value > 0))
    return withTiming(to, { duration: 0 }, callback);
  return {
    kind: "spring",
    to,
    stiffness,
    damping,
    mass,
    velocity: config.velocity ?? 0,
    overshootClamping: config.overshootClamping ?? false,
    restDisplacementThreshold: config.restDisplacementThreshold ?? 0.01,
    restSpeedThreshold: config.restSpeedThreshold ?? 2,
    callback,
  };
}
/** How quickly Reanimated's decay slows: its deceleration is scaled by this. */
const DECAY_SLOPE_FACTOR = 0.1;
export type WithDecayConfig = {
  /** Initial speed in units per second (a pan gesture's `velocityX`). */
  velocity?: number;
  /** How slowly the speed fades, per millisecond; 0.998 by default. */
  deceleration?: number;
  velocityFactor?: number;
  /** The value stops at these bounds. */
  clamp?: readonly [min: number, max: number];
  rubberBandEffect?: boolean;
  rubberBandFactor?: number;
  reduceMotion?: unknown;
};
/**
 * Moves the value from its current position at `velocity` and slows it down
 * exponentially, as Reanimated's `withDecay` does (the flick of a pan gesture).
 * It stops when the motion falls under a tenth of a unit per frame or the value
 * reaches `clamp`. A rubber band past the bounds is not drawn; the value stops
 * at the bound.
 */
export function withDecay(
  config: WithDecayConfig = {},
  callback?: (finished: boolean, current: Animatable) => void,
): Animation {
  const velocity = config.velocity ?? 0,
    deceleration = config.deceleration ?? 0.998,
    factor = config.velocityFactor ?? 1;
  if (!Number.isFinite(velocity) || !(factor > 0) || !(deceleration < 1))
    throw new RokuHostError(
      "C06_ANIMATION_VALUE",
      "withDecay needs a finite velocity, a positive velocityFactor and a deceleration below 1",
    );
  if (config.clamp && (config.clamp.length !== 2 || !(config.clamp[0] <= config.clamp[1])))
    throw new RokuHostError("C06_ANIMATION_VALUE", "withDecay clamp must be [min, max]");
  if (config.rubberBandEffect)
    degraded(
      "C06_ANIMATION_VALUE",
      "withDecay's rubberBandEffect is not drawn; the value stops at the clamp bound.",
      "C06_ANIMATION_VALUE:rubberBandEffect",
    );
  return {
    kind: "decay",
    // The adapter's decay counts units per millisecond.
    velocity: (velocity * factor) / 1000,
    deceleration: 1 - (1 - deceleration) * DECAY_SLOPE_FACTOR,
    ...(config.clamp ? { clamp: config.clamp } : {}),
    callback,
  };
}
export function cancelAnimation(value: SharedValue<unknown>): void {
  (value as MutableValue<unknown>).cancel();
}

export function useSharedValue<T>(initial: T): MutableValue<T> {
  const value = useMemo(() => makeMutable(initial), []);
  useLayoutEffect(() => () => value.cancel(), [value]);
  return value;
}
function useReactive<T>(updater: () => T): T {
  const evaluation = collectValues(updater),
    dependencies = [...evaluation.dependencies];
  const subscribe = (callback: () => void) => {
    const releases = dependencies.map((value) => value.subscribe(callback));
    return () => releases.forEach((release) => release());
  };
  useSyncExternalStore(subscribe, () => dependencies.map((value) => value.version).join(":"));
  return evaluation.value;
}
export function useAnimatedStyle<T extends object>(
  updater: () => T,
  _dependencies?: readonly unknown[],
): T {
  return useReactive(updater);
}
export function useDerivedValue<T extends Animatable>(
  updater: () => T | Animation,
  _dependencies?: readonly unknown[],
): MutableValue<T> {
  const mapper = useMemo(() => createDerivedMapper(isTimingTarget(updater()) as T), []);
  useLayoutEffect(() => mapper.mount(), [mapper]);
  useLayoutEffect(() => mapper.commit(updater));
  return mapper.value;
}
function isTimingTarget(value: Animatable | Animation): Animatable {
  if (value && typeof value === "object" && "kind" in value) {
    const animation = value as Animation;
    if (animation.kind === "timing" || animation.kind === "spring") return animation.to;
    if (animation.kind === "decay") return 0;
    if (animation.kind === "delay" || animation.kind === "repeat")
      return isTimingTarget(animation.animation);
    const last = animation.animations[animation.animations.length - 1];
    return last ? isTimingTarget(last) : 0;
  }
  return value as Animatable;
}
export function createAnimatedComponent<P extends object>(
  Component: ComponentType<P>,
): ComponentType<P> {
  // Animated styles subscribe through their hook; preserve refs and primitive identity here.
  const AnimatedComponent = forwardRef<unknown, P>((props, ref) =>
    createElement(styleComponent(Component), { ...props, ref } as P),
  );
  AnimatedComponent.displayName = `RokuAnimated(${Component.displayName ?? Component.name ?? "Component"})`;
  return AnimatedComponent as unknown as ComponentType<P>;
}
export interface AnimatedRef<T> {
  (value?: T | null): T | null;
  current: T | null;
}
export function useAnimatedRef<T>(): AnimatedRef<T> {
  return useMemo(() => {
    const callback = ((value?: T | null) => {
      if (value !== undefined) callback.current = value;
      return callback.current;
    }) as AnimatedRef<T>;
    callback.current = null;
    return callback;
  }, []);
}
export function useEvent<T>(
  handler: (event: T) => void,
  _events?: readonly string[],
  _rebuild?: boolean,
): (event: T | { nativeEvent: T }) => void {
  const latest = useRef(handler);
  latest.current = handler;
  return useMemo(
    () => (event) =>
      latest.current(
        event && typeof event === "object" && "nativeEvent" in event
          ? event.nativeEvent
          : (event as T),
      ),
    [],
  );
}
export function dispatchCommand(
  ref: { current?: unknown } | (() => unknown),
  command: string,
  args: unknown[] = [],
): void {
  const target = typeof ref === "function" ? ref() : ref.current;
  if (
    !target ||
    typeof target !== "object" ||
    typeof (target as Record<string, unknown>)[command] !== "function"
  ) {
    // Reanimated's dispatchCommand does nothing for a view that lacks the command.
    degraded(
      "C06_COMMAND",
      `Native command ${command} is unavailable on this target; it is not sent.`,
      `C06_COMMAND:${command}`,
    );
    return;
  }
  (target as Record<string, (...args: unknown[]) => void>)[command](...args);
}
export function interpolate(
  value: number,
  input: readonly number[],
  output: readonly number[],
  extrapolate:
    | "clamp"
    | "extend"
    | "identity"
    | { extrapolateLeft?: string; extrapolateRight?: string } = "extend",
): number {
  if (
    input.length < 2 ||
    input.length !== output.length ||
    input.some((item, index) => !Number.isFinite(item) || (index > 0 && item <= input[index - 1]))
  )
    throw new RokuHostError(
      "C06_INTERPOLATE",
      "Interpolation ranges must have matching length and increasing finite input",
    );
  const left =
      typeof extrapolate === "string" ? extrapolate : (extrapolate.extrapolateLeft ?? "extend"),
    right =
      typeof extrapolate === "string" ? extrapolate : (extrapolate.extrapolateRight ?? "extend");
  if (value < input[0]) {
    if (left === "clamp") return output[0];
    if (left === "identity") return value;
  }
  if (value > input[input.length - 1]) {
    if (right === "clamp") return output[output.length - 1];
    if (right === "identity") return value;
  }
  let segment = 0;
  while (segment < input.length - 2 && value > input[segment + 1]) segment++;
  return (
    output[segment] +
    ((value - input[segment]) / (input[segment + 1] - input[segment])) *
      (output[segment + 1] - output[segment])
  );
}
export default Object.freeze({
  createAnimatedComponent,
  View: createAnimatedComponent(View),
  Text: createAnimatedComponent(Text),
  Image: createAnimatedComponent(Image),
  ScrollView: createAnimatedComponent(ScrollView),
});
