import {
  createElement,
  forwardRef,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";
import { View, Text } from "../react-native/primitives";
import { Image } from "../react-native/image";
import { FlatList } from "../react-native/flatList";
import { State } from "../react-native/gestureHandler";
import { observeScrollOffset, ScrollView } from "../react-native/scrollView";
import { styleComponent } from "../react-native/styleInterop";
import { createDerivedMapper } from "./derivedValue";
import { degraded } from "../host/degrade";
import { rokuColor } from "../react-native/styleSheet";
import { RokuHostError } from "../scene/sceneGraph.types";
import { animationClock } from "./clock";
import {
  collectValues,
  isAnimation,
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
export * from "./layoutAnimations";
import { keyframeCompletions, noteLayoutAnimation } from "./layoutAnimationNote";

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
export const Reanimated3DefaultSpringConfig = Object.freeze({
  damping: 10,
  mass: 1,
  stiffness: 100,
});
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
  return animatedStyleTarget(useReactive(updater)) as T;
}

function animatedStyleTarget(value: unknown): unknown {
  if (isAnimation(value)) {
    degraded(
      "C06_ANIMATION_VALUE",
      "An animation returned from useAnimatedStyle is drawn at its target. Animations assigned to a shared value play normally.",
      "C06_ANIMATION_VALUE:animated-style",
    );
    return isTimingTarget(value);
  }
  if (Array.isArray(value)) {
    const resolved = value.map(animatedStyleTarget);
    return resolved.some((item, index) => !Object.is(item, value[index])) ? resolved : value;
  }
  if (
    value === null ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return value;
  let resolved: Record<string, unknown> | undefined;
  for (const [name, item] of Object.entries(value)) {
    const target = animatedStyleTarget(item);
    if (!Object.is(item, target)) (resolved ??= { ...value })[name] = target;
  }
  return resolved ?? value;
}
/** Like `useAnimatedStyle`, for the props of an animated component (`animatedProps`). */
export function useAnimatedProps<T extends object>(
  updater: () => T,
  _dependencies?: readonly unknown[] | null,
  _adapters?: unknown,
): T {
  return useReactive(updater);
}
/**
 * Runs `react` with what `prepare` returns, once when the component mounts
 * (the previous result is `null`) and again each time a shared value that
 * `prepare` read changes and its result is different. Reactions run right
 * after the change, on the JavaScript runtime.
 */
export function useAnimatedReaction<T>(
  prepare: () => T,
  react: (prepared: T, previous: T | null) => void,
  dependencies?: readonly unknown[],
): void {
  const latest = useRef({ prepare, react });
  latest.current = { prepare, react };
  const rerun = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => {
    let previous: T | null = null,
      first = true,
      running = false,
      again = false,
      stopped = false;
    const releases = new Map<MutableValue<unknown>, () => void>();
    const run = () => {
      if (stopped) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        let passes = 0;
        do {
          again = false;
          const next = collectValues(latest.current.prepare);
          for (const [dependency, release] of releases)
            if (!next.dependencies.has(dependency)) {
              release();
              releases.delete(dependency);
            }
          for (const dependency of next.dependencies)
            if (!releases.has(dependency)) releases.set(dependency, dependency.subscribe(run));
          if (first || !Object.is(next.value, previous)) {
            const before = first ? null : previous;
            first = false;
            previous = next.value;
            latest.current.react(next.value, before);
          }
          if (++passes > 100)
            throw new RokuHostError("C06_ANIMATION_CYCLE", "Animated reactions cannot stabilize");
        } while (again && !stopped);
      } finally {
        running = false;
      }
    };
    rerun.current = run;
    run();
    return () => {
      stopped = true;
      rerun.current = undefined;
      for (const release of releases.values()) release();
      releases.clear();
    };
  }, []);
  // A changed dependency list asks the reaction to look again.
  useLayoutEffect(() => rerun.current?.(), dependencies ?? []);
}
/** A scroll handler's phases, as `useAnimatedScrollHandler` takes them. */
type ScrollPhases = {
  onScroll?: (event: any, context?: object) => void;
  onBeginDrag?: (event: any, context?: object) => void;
  onEndDrag?: (event: any, context?: object) => void;
  onMomentumBegin?: (event: any, context?: object) => void;
  onMomentumEnd?: (event: any, context?: object) => void;
};
const scrollPhases = Symbol("rokuScrollPhases");
/**
 * A scroll handler for an animated `ScrollView` or `FlatList`: give it `onScroll`
 * as a function, or an object with `onScroll`, `onBeginDrag`, `onEndDrag`,
 * `onMomentumBegin` and `onMomentumEnd`. Each receives the scroll event's
 * `contentOffset`, `contentSize` and `layoutMeasurement`.
 */
export function useAnimatedScrollHandler(
  handlers: ScrollPhases | ScrollPhases["onScroll"],
  _dependencies?: readonly unknown[],
): (event: unknown) => void {
  const latest = useRef(handlers);
  latest.current = handlers;
  return useMemo(() => {
    const phase = (name: keyof ScrollPhases) => (event: unknown) => {
      const current = latest.current,
        handler =
          typeof current === "function"
            ? name === "onScroll"
              ? current
              : undefined
            : current?.[name];
      const payload =
        event && typeof event === "object" && "nativeEvent" in event
          ? (event as { nativeEvent: unknown }).nativeEvent
          : event;
      handler?.(payload, {});
    };
    const onScroll = phase("onScroll") as ((event: unknown) => void) & {
      [scrollPhases]?: Record<string, (event: unknown) => void>;
    };
    onScroll[scrollPhases] = {
      onScrollBeginDrag: phase("onBeginDrag"),
      onScrollEndDrag: phase("onEndDrag"),
      onMomentumScrollBegin: phase("onMomentumBegin"),
      onMomentumScrollEnd: phase("onMomentumEnd"),
    };
    return onScroll;
  }, []);
}
/** What custom event hooks (`useEvent`) ask of their handler list; nothing is compiled on Roku. */
export function useHandler(
  _handlers: unknown,
  _dependencies?: readonly unknown[],
): { context: object; doDependenciesDiffer: boolean; useWeb: boolean } {
  return useMemo(() => ({ context: {}, doDependenciesDiffer: false, useWeb: true }), []);
}
type GestureStateEvent = { state: number; oldState: number };
type GesturePayload<T> = T extends { nativeEvent: infer Payload } ? Payload : T;
type GestureCallbacks<Event, Context> = {
  onStart?: (event: Event, context: Context) => void;
  onActive?: (event: Event, context: Context) => void;
  onEnd?: (event: Event, context: Context) => void;
  onFail?: (event: Event, context: Context) => void;
  onCancel?: (event: Event, context: Context) => void;
  onFinish?: (event: Event, context: Context, interrupted: boolean) => void;
};

/** Reanimated 2/3 event contract. Roku does not synthesize touch gestures from remote input. */
export function useAnimatedGestureHandler<
  T extends GestureStateEvent | { nativeEvent: GestureStateEvent } = GestureStateEvent,
  Context extends Record<string, unknown> = Record<string, unknown>,
>(
  handlers: GestureCallbacks<GesturePayload<T>, Context>,
  dependencies?: readonly unknown[],
): EventHandler<GesturePayload<T>> {
  degraded(
    "C06_TOUCH_GESTURE",
    "Legacy gesture handlers receive supplied gesture events. A Roku remote does not generate touch gestures.",
  );
  const { context, doDependenciesDiffer } = useHandler(handlers, dependencies);
  return useEvent(
    (event: GesturePayload<T>) => {
      if (!event || typeof event !== "object" || !("state" in event) || !("oldState" in event))
        return;
      const { state, oldState } = event;
      const values = context as Context;
      if (state === State.BEGAN) handlers.onStart?.(event, values);
      else if (state === State.ACTIVE) handlers.onActive?.(event, values);
      else {
        if (state === State.END && oldState === State.ACTIVE) handlers.onEnd?.(event, values);
        if (state === State.FAILED && oldState === State.BEGAN) handlers.onFail?.(event, values);
        if (state === State.CANCELLED && oldState === State.ACTIVE)
          handlers.onCancel?.(event, values);
        if (oldState === State.BEGAN || oldState === State.ACTIVE)
          handlers.onFinish?.(event, values, state === State.CANCELLED || state === State.FAILED);
      }
    },
    ["onGestureHandlerStateChange", "onGestureHandlerEvent"],
    doDependenciesDiffer,
  );
}
export type FrameInfo = {
  timestamp: number;
  timeSincePreviousFrame: number | null;
  timeSinceFirstFrame: number;
};
/** Calls `callback` every animation frame while active, until the component unmounts. */
export function useFrameCallback(callback: (frame: FrameInfo) => void, autostart = true) {
  const latest = useRef(callback);
  latest.current = callback;
  return useMemo(() => {
    let handle: unknown,
      active = false,
      first = 0,
      previous: number | null = null;
    const tick = () => {
      const timestamp = animationClock.now();
      if (!first) first = timestamp;
      latest.current({
        timestamp,
        timeSincePreviousFrame: previous === null ? null : timestamp - previous,
        timeSinceFirstFrame: timestamp - first,
      });
      previous = timestamp;
      if (active) handle = animationClock.request(tick);
    };
    const control = {
      callbackId: 0,
      get isActive() {
        return active;
      },
      setActive(next: boolean) {
        if (next === active) return;
        active = next;
        if (next) {
          first = 0;
          previous = null;
          handle = animationClock.request(tick);
        } else if (handle != null) animationClock.cancel(handle);
      },
    };
    if (autostart) control.setActive(true);
    return control;
  }, []);
}
export const ReduceMotion = Object.freeze({
  System: "system",
  Always: "always",
  Never: "never",
} as const);
export type ReduceMotion = (typeof ReduceMotion)[keyof typeof ReduceMotion];
/** Roku has no reduce-motion setting. */
export function useReducedMotion(): boolean {
  return false;
}
export function ReducedMotionConfig(_props: { mode?: ReduceMotion }): null {
  return null;
}
export const KeyboardState = Object.freeze({
  UNKNOWN: 0,
  OPENING: 1,
  OPEN: 2,
  CLOSING: 3,
  CLOSED: 4,
} as const);
/** Roku's keyboard is a system dialog that does not move the app, so the height stays 0. */
export function useAnimatedKeyboard(_options?: unknown): {
  height: MutableValue<number>;
  state: MutableValue<number>;
} {
  return useMemo(
    () => ({ height: makeMutable(0), state: makeMutable<number>(KeyboardState.CLOSED) }),
    [],
  );
}
export function LayoutAnimationConfig(props: { children?: ReactNode }): ReactNode {
  return props.children ?? null;
}
export const ReanimatedLogLevel = Object.freeze({ warn: 1, error: 2 } as const);
export function configureReanimatedLogger(_config?: unknown): void {}
export function enableLayoutAnimations(_enabled?: boolean, _isWeb?: boolean): void {}
export function isReanimated3(): boolean {
  return true;
}
/** Reanimated 3 keeps the old probe as an alias for the implementation version. */
export { isReanimated3 as isConfigured };
export const reanimatedVersion = "4.5.3";
export function isSharedValue(value: unknown): value is SharedValue<unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    "addListener" in value &&
    "modify" in value &&
    "get" in value
  );
}
export function useDerivedValue<T>(
  updater: () => T | Animation,
  _dependencies?: readonly unknown[],
): MutableValue<T> {
  const mapper = useMemo(() => createDerivedMapper(isTimingTarget(updater()) as T), []);
  useLayoutEffect(() => mapper.mount(), [mapper]);
  useLayoutEffect(() => mapper.commit(updater));
  return mapper.value;
}
function isTimingTarget<T>(value: T | Animation): T | Animatable {
  if (isAnimation(value)) {
    const animation = value;
    if (animation.kind === "timing" || animation.kind === "spring") return animation.to;
    if (animation.kind === "decay") return 0;
    if (animation.kind === "delay" || animation.kind === "repeat")
      return isTimingTarget<Animatable>(animation.animation) as Animatable;
    const last = animation.animations[animation.animations.length - 1];
    return last ? (isTimingTarget<Animatable>(last) as Animatable) : 0;
  }
  return value as T;
}
const layoutProps = [
  "entering",
  "exiting",
  "layout",
  "sharedTransitionTag",
  "sharedTransitionStyle",
];
/** The host props of an animated component: `animatedProps` and a scroll handler's phases applied, layout animation props dropped (nothing animates a layout change). */
function animatedHostProps(props: Record<string, unknown>): Record<string, unknown> {
  const phases = (props.onScroll as { [scrollPhases]?: Record<string, unknown> } | undefined)?.[
    scrollPhases
  ];
  if (!phases && !("animatedProps" in props) && !layoutProps.some((name) => name in props))
    return props;
  const { animatedProps, ...rest } = props;
  for (const name of layoutProps) {
    if (rest[name] != null) noteLayoutAnimation();
    delete rest[name];
  }
  const merged = { ...phases, ...rest, ...(animatedProps as object | undefined) };
  return merged;
}
/** The props every animated component takes besides its own. */
export interface AnimatedComponentProps {
  entering?: unknown;
  exiting?: unknown;
  layout?: unknown;
  animatedProps?: unknown;
  sharedTransitionTag?: string;
  sharedTransitionStyle?: unknown;
}
export function createAnimatedComponent<P extends object>(
  Component: ComponentType<P>,
): ComponentType<P & AnimatedComponentProps> {
  // Animated styles subscribe through their hook; preserve refs and primitive identity here.
  const AnimatedComponent = forwardRef<unknown, P>((props, ref) => {
    const entered = useRef(false);
    const { entering } = props as AnimatedComponentProps;
    useLayoutEffect(() => {
      if (entered.current) return;
      entered.current = true;
      if (entering && typeof entering === "object") keyframeCompletions.get(entering)?.(true);
    }, []);
    return createElement(styleComponent(Component), {
      ...animatedHostProps(props as Record<string, unknown>),
      ref,
    } as P);
  });
  AnimatedComponent.displayName = `RokuAnimated(${Component.displayName ?? Component.name ?? "Component"})`;
  return AnimatedComponent as unknown as ComponentType<P & AnimatedComponentProps>;
}
export interface AnimatedRef<T> {
  (value?: T | null): T | null;
  current: T | null;
}
const refObservers = new WeakMap<object, Set<(target: unknown) => void>>();
export function useAnimatedRef<T>(): AnimatedRef<T> {
  return useMemo(() => {
    const observers = new Set<(target: unknown) => void>();
    const callback = ((value?: T | null) => {
      if (value !== undefined && value !== callback.current) {
        callback.current = value;
        for (const observe of observers) observe(value);
      }
      return callback.current;
    }) as AnimatedRef<T>;
    callback.current = null;
    refObservers.set(callback, observers);
    return callback;
  }, []);
}

/** Follow the mounted ScrollView, including when React replaces the ref target. */
export function useScrollOffset<T>(
  ref: AnimatedRef<T> | null,
  providedOffset?: SharedValue<number>,
): SharedValue<number> {
  const localOffset = useSharedValue(0);
  const offset = providedOffset ?? localOffset;
  useLayoutEffect(() => {
    if (!ref) return;
    let release: (() => void) | undefined;
    const connect = (target: unknown) => {
      release?.();
      release = observeScrollOffset(target, (value) => {
        offset.value = value;
      });
      if (target && !release)
        degraded(
          "C06_COMMAND",
          "useScrollOffset requires a mounted Roku ScrollView.",
          "C06_COMMAND:useScrollOffset",
        );
    };
    const observers = refObservers.get(ref);
    observers?.add(connect);
    connect(ref.current);
    return () => {
      observers?.delete(connect);
      release?.();
    };
  }, [ref, offset]);
  return offset;
}
/** @deprecated Use useScrollOffset. */
export const useScrollViewOffset = useScrollOffset;
/** What Reanimated's `useEvent` handler carries for a library that registers it with a native view (react-native-keyboard-controller). Roku sends such a view no native events, so registering does nothing. */
export interface WorkletEventHandler {
  registerForEvents(viewTag: number, fallbackEventName?: string): void;
  unregisterFromEvents(): void;
  updateEventHandler(newWorklet: unknown, newEvents: unknown): void;
}
export type EventHandler<T> = ((event: T | { nativeEvent: T }) => void) & {
  workletEventHandler: WorkletEventHandler;
  current: WorkletEventHandler;
};
export function useEvent<T>(
  handler: (event: T) => void,
  _events?: readonly string[],
  _rebuild?: boolean,
): EventHandler<T> {
  const latest = useRef(handler);
  latest.current = handler;
  return useMemo(() => {
    const call = ((event: T | { nativeEvent: T }) =>
      latest.current(
        event && typeof event === "object" && "nativeEvent" in event
          ? event.nativeEvent
          : (event as T),
      )) as EventHandler<T>;
    const workletEventHandler: WorkletEventHandler = {
      registerForEvents: () => {},
      unregisterFromEvents: () => {},
      updateEventHandler: () => {},
    };
    call.workletEventHandler = workletEventHandler;
    call.current = workletEventHandler;
    return call;
  }, []);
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
export const Extrapolation = Object.freeze({
  IDENTITY: "identity",
  CLAMP: "clamp",
  EXTEND: "extend",
} as const);
export type ExtrapolationType = "identity" | "clamp" | "extend" | undefined;
/** @deprecated Reanimated renamed it `Extrapolation`. */
export const Extrapolate = Extrapolation;
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
/**
 * A color between the `output` colors, as an `rgba()` string. The channels
 * are mixed in RGB whichever `colorSpace` is asked for; the value is clamped
 * to the range, as Reanimated does.
 */
export function interpolateColor(
  value: number,
  input: readonly number[],
  output: readonly string[],
  _colorSpace: "RGB" | "HSV" | "LAB" = "RGB",
  _options?: unknown,
): string {
  const channels = output.map((color) => {
    const argb = Number(rokuColor(color)) >>> 0;
    return [(argb >>> 24) & 255, (argb >>> 16) & 255, (argb >>> 8) & 255, (argb & 255) / 255];
  });
  const [r, g, b, a] = [0, 1, 2, 3].map((channel) =>
    interpolate(
      value,
      input,
      channels.map((entry) => entry[channel]),
      "clamp",
    ),
  );
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.round(a * 1000) / 1000})`;
}
/** Scrolls an animated scroll view to a position, as the view's own `scrollTo` does. */
export function scrollTo(
  ref: { current?: unknown } | (() => unknown),
  x: number,
  y: number,
  animated: boolean,
): void {
  const target = typeof ref === "function" ? ref() : ref.current;
  const scroll = (target as { scrollTo?: (options: object) => void } | null | undefined)?.scrollTo;
  if (typeof scroll !== "function") {
    degraded(
      "C06_COMMAND",
      "scrollTo found no scroll view behind the ref, so it does nothing.",
      "C06_COMMAND:scrollTo",
    );
    return;
  }
  scroll.call(target, { x, y, animated });
}
/** The view's position is not read back synchronously on Roku, so `measure` answers `null`, as Reanimated does for a view it cannot measure. */
export function measure(_ref: unknown): null {
  return null;
}
/** Reanimated reads props on its UI thread only when they are listed first; nothing here runs apart from React, so the lists are accepted and unused. */
export function addWhitelistedUIProps(_props: Record<string, boolean>): void {}
export function addWhitelistedNativeProps(_props: Record<string, boolean>): void {}
export default Object.freeze({
  addWhitelistedUIProps,
  addWhitelistedNativeProps,
  createAnimatedComponent,
  View: createAnimatedComponent(View),
  Text: createAnimatedComponent(Text),
  Image: createAnimatedComponent(Image),
  ScrollView: createAnimatedComponent(ScrollView),
  FlatList: createAnimatedComponent(FlatList as never) as unknown as typeof FlatList,
});

export * from "../compatibility/reanimated";
