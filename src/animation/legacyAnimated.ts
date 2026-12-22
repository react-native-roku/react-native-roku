/// <reference path="../types/normalize-colors.d.ts" />
import normalizeColor from "@react-native/normalize-colors";
import { createElement, forwardRef, type ComponentProps, type ComponentType } from "react";
import { makeMutable, type Animation, type MutableValue } from "./sharedValue";
import { Easing, useReactive as useAnimatedStyle, withDelay, withTiming } from "./motion";
import { createInterpolation, type InterpolationConfig } from "./interpolation";
import { springFromBouncinessAndSpeed, springFromTensionAndFriction } from "./springConfig";
import { View, Text } from "../react-native/primitives";
import { Image } from "../react-native/image";
import { FlatList } from "../react-native/flatList";
import { ScrollView } from "../react-native/scrollView";
import { SectionList } from "../react-native/sectionList";
import { styleComponent } from "../react-native/styleInterop";
import { degraded, warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
export { Easing };
let listenerID = 0;
type NativeDriverConfig = { useNativeDriver?: boolean };
class AnimatedNode<T extends number | string = number> {
  private readonly forwarded = new Map<string, Array<[AnimatedNode<number | string>, string]>>();
  constructor(
    readonly read: () => T,
    /** The nodes this one is computed from; its listeners listen to them. */
    private readonly sources: readonly AnimatedNode<number | string>[] = [],
  ) {}
  /** Calls `callback` with this node's value whenever a value it is derived from changes. */
  addListener(callback: (event: { value: T }) => void): string {
    const id = `derived-${++listenerID}`;
    this.forwarded.set(
      id,
      this.sources.map((source) => [
        source,
        source.addListener(() => callback({ value: this.read() })),
      ]),
    );
    return id;
  }
  removeListener(id: string): void {
    for (const [source, inner] of this.forwarded.get(id) ?? []) source.removeListener(inner);
    this.forwarded.delete(id);
  }
  removeAllListeners(): void {
    for (const id of [...this.forwarded.keys()]) this.removeListener(id);
  }
  interpolate(config: InterpolationConfig<number>): AnimatedNode<number>;
  interpolate(config: InterpolationConfig<string>): AnimatedNode<string>;
  interpolate(config: InterpolationConfig): AnimatedNode<number | string> {
    return new AnimatedInterpolation(this, config);
  }
  __getValue(): T {
    return this.read();
  }
}
class AnimatedInterpolation extends AnimatedNode<number | string> {
  constructor(parent: AnimatedNode<number | string>, config: InterpolationConfig) {
    const map = createInterpolation(config);
    super(() => {
      const value = parent.read();
      if (typeof value !== "number")
        throw new RokuHostError(
          "C06_INTERPOLATE",
          "Cannot interpolate an input which is not a number",
        );
      return map(value);
    }, [parent]);
  }
}
export class Value extends AnimatedNode {
  readonly mutable: MutableValue<number>;
  private readonly offset: MutableValue<number>;
  private readonly startingValue: number;
  private readonly listenerIDs = new Set<number>();
  constructor(initial: number, config?: NativeDriverConfig) {
    const value = makeMutable(initial),
      offset = makeMutable(0);
    super(() => value.value + offset.value);
    this.mutable = value;
    this.offset = offset;
    this.startingValue = initial;
    warnNativeDriver(config);
  }
  setValue(value: number): void {
    this.mutable.value = value;
  }
  setOffset(value: number): void {
    this.offset.value = value;
  }
  flattenOffset(): void {
    this.mutable.value += this.offset.value;
    this.offset.value = 0;
  }
  extractOffset(): void {
    this.offset.value += this.mutable.value;
    this.mutable.value = 0;
  }
  stopAnimation(callback?: (value: number) => void): void {
    this.mutable.cancel();
    if (callback) notifyAnimationEnd(callback, this.read());
  }
  /** Stops any animation and puts the value back to what it was created with. */
  resetAnimation(callback?: (value: number) => void): void {
    this.stopAnimation(callback);
    this.mutable.value = this.startingValue;
  }
  addListener(callback: (event: { value: number }) => void): string {
    const id = ++listenerID;
    this.listenerIDs.add(id);
    const listener = () => callback({ value: this.read() });
    this.mutable.addListener(id, listener);
    this.offset.addListener(id, listener);
    return String(id);
  }
  removeListener(id: string): void {
    this.mutable.removeListener(Number(id));
    this.offset.removeListener(Number(id));
    this.listenerIDs.delete(Number(id));
  }
  removeAllListeners(): void {
    for (const id of this.listenerIDs) this.removeListener(String(id));
  }
}
interface XY {
  x: number;
  y: number;
}
/** Two `Value`s moved together, as in React Native. */
export class ValueXY {
  readonly x: Value;
  readonly y: Value;
  private readonly listeners = new Map<string, [string, string]>();
  constructor(
    initial: { x: number | Value; y: number | Value } = { x: 0, y: 0 },
    config?: NativeDriverConfig,
  ) {
    const axis = (value: number | Value) => {
      if (typeof value === "number") return new Value(value);
      if (value instanceof Value) return value;
      throw new RokuHostError(
        "C06_ANIMATION_VALUE",
        "ValueXY must be created from numbers or Animated.Value instances",
      );
    };
    this.x = axis(initial.x);
    this.y = axis(initial.y);
    warnNativeDriver(config);
  }
  setValue(value: XY): void {
    this.x.setValue(value.x);
    this.y.setValue(value.y);
  }
  setOffset(offset: XY): void {
    this.x.setOffset(offset.x);
    this.y.setOffset(offset.y);
  }
  flattenOffset(): void {
    this.x.flattenOffset();
    this.y.flattenOffset();
  }
  extractOffset(): void {
    this.x.extractOffset();
    this.y.extractOffset();
  }
  __getValue(): XY {
    return { x: this.x.__getValue(), y: this.y.__getValue() };
  }
  resetAnimation(callback?: (value: XY) => void): void {
    this.x.resetAnimation();
    this.y.resetAnimation();
    if (callback) notifyAnimationEnd(callback, this.__getValue());
  }
  stopAnimation(callback?: (value: XY) => void): void {
    this.x.stopAnimation();
    this.y.stopAnimation();
    if (callback) notifyAnimationEnd(callback, this.__getValue());
  }
  addListener(callback: (value: XY) => void): string {
    const id = String(++listenerID),
      joint = () => callback(this.__getValue());
    this.listeners.set(id, [this.x.addListener(joint), this.y.addListener(joint)]);
    return id;
  }
  removeListener(id: string): void {
    const ids = this.listeners.get(id);
    if (!ids) return;
    this.x.removeListener(ids[0]);
    this.y.removeListener(ids[1]);
    this.listeners.delete(id);
  }
  removeAllListeners(): void {
    this.x.removeAllListeners();
    this.y.removeAllListeners();
    this.listeners.clear();
  }
  getLayout(): { left: Value; top: Value } {
    return { left: this.x, top: this.y };
  }
  getTranslateTransform(): [{ translateX: Value }, { translateY: Value }] {
    return [{ translateX: this.x }, { translateY: this.y }];
  }
}
interface RGBA {
  r: number | Value;
  g: number | Value;
  b: number | Value;
  a: number | Value;
}
/** What `Animated.Color` and its animations accept: a color string or channels. */
export type ColorInput = string | RGBA | null | undefined;
const channelsOf = (color: string | RGBA | null | undefined) => {
  if (color == null) return { r: 0, g: 0, b: 0, a: 1 };
  if (typeof color === "object") return color;
  const parsed = normalizeColor(color);
  if (parsed === null || parsed === undefined)
    throw new RokuHostError("C06_ANIMATION_VALUE", `Animated.Color cannot read the color ${color}`);
  // normalizeColor returns 0xRRGGBBAA.
  return {
    r: (parsed >>> 24) & 255,
    g: (parsed >>> 16) & 255,
    b: (parsed >>> 8) & 255,
    a: (parsed & 255) / 255,
  };
};
const numbers = (color: ColorInput) => {
  const channels = channelsOf(color);
  const read = (value: number | Value) => (typeof value === "number" ? value : value.__getValue());
  return { r: read(channels.r), g: read(channels.g), b: read(channels.b), a: read(channels.a) };
};
const clamp = (value: number, high: number) => Math.min(high, Math.max(0, value));
/** Four `Value`s (red, green, blue, alpha) that read as an `rgba()` string, as in React Native. */
export class Color extends AnimatedNode<string> {
  readonly r: Value;
  readonly g: Value;
  readonly b: Value;
  readonly a: Value;
  constructor(valueIn?: ColorInput, config?: NativeDriverConfig) {
    const channels = channelsOf(valueIn);
    const axis = (value: number | Value) => {
      if (typeof value === "number") return new Value(value);
      if (value instanceof Value) return value;
      throw new RokuHostError(
        "C06_ANIMATION_VALUE",
        "Animated.Color channels must be numbers or Animated.Value instances",
      );
    };
    const r = axis(channels.r),
      g = axis(channels.g),
      b = axis(channels.b),
      a = axis(channels.a);
    super(
      () =>
        `rgba(${Math.round(clamp(r.__getValue(), 255))}, ${Math.round(clamp(g.__getValue(), 255))}, ${Math.round(clamp(b.__getValue(), 255))}, ${clamp(a.__getValue(), 1)})`,
      [r, g, b, a],
    );
    this.r = r;
    this.g = g;
    this.b = b;
    this.a = a;
    warnNativeDriver(config);
  }
  /** Sets every channel from a color string or channel values. */
  setValue(value: ColorInput): void {
    const next = numbers(value);
    this.r.setValue(next.r);
    this.g.setValue(next.g);
    this.b.setValue(next.b);
    this.a.setValue(next.a);
  }
  stopAnimation(callback?: (value: string) => void): void {
    for (const channel of [this.r, this.g, this.b, this.a]) channel.stopAnimation();
    if (callback) notifyAnimationEnd(callback, this.__getValue());
  }
  resetAnimation(callback?: (value: string) => void): void {
    for (const channel of [this.r, this.g, this.b, this.a]) channel.resetAnimation();
    if (callback) notifyAnimationEnd(callback, this.__getValue());
  }
}
/** Animates the four channels of a `Color` toward the target color. */
function channels<C extends { toValue?: unknown }>(
  value: Color,
  config: C,
  make: (channel: Value, config: C) => CompositeAnimation,
): CompositeAnimation {
  const to = numbers(config.toValue as ColorInput);
  return parallel(
    (["r", "g", "b", "a"] as const).map((name) =>
      make(value[name], { ...config, toValue: to[name] }),
    ),
    { stopTogether: false },
  );
}
function resolve(value: unknown): unknown {
  if (value instanceof AnimatedNode) return value.read();
  if (Array.isArray(value)) return value.map(resolve);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)]));
  return value;
}
function createAnimatedComponent<P extends object>(Component: ComponentType<P>) {
  return forwardRef<unknown, P & { style?: unknown }>((props, ref) => {
    const style = useAnimatedStyle(() => resolve(props.style) as object);
    return createElement(styleComponent(Component), {
      ...props,
      style,
      ref,
    } as P);
  });
}
let animatedView:
  ReturnType<typeof createAnimatedComponent<ComponentProps<typeof View>>> | undefined;
export function nativeAnimatedView() {
  return (animatedView ??= createAnimatedComponent(View));
}
export interface CompositeAnimation {
  start(callback?: (result: { finished: boolean }) => void): void;
  stop(): void;
  reset(): void;
}
type EndCallback = (result: { finished: boolean }) => void;
const warnCompletionCallback = () =>
  warnOnce(
    "animated-completion",
    "C06_ANIMATED_CALLBACK",
    "An Animated completion callback failed. Other animations and notifications can continue.",
  );

function notifyAnimationEnd<Result>(
  callback: ((result: Result) => void) | null | undefined,
  result: Result,
): void {
  if (!callback) return;
  try {
    void Promise.resolve(callback(result)).catch(warnCompletionCallback);
  } catch {
    warnCompletionCallback();
  }
}

interface DrivenConfig {
  /** Accepted for upstream compatibility; the Roku JS executor always runs the animation. */
  useNativeDriver?: boolean;
  isInteraction?: boolean;
  delay?: number;
  onComplete?: EndCallback | null;
}
interface TimingConfig extends DrivenConfig {
  toValue: number | XY | ColorInput;
  duration?: number;
  easing?: (value: number) => number;
}
interface SpringConfig extends DrivenConfig {
  toValue: number | XY | ColorInput;
  overshootClamping?: boolean;
  restDisplacementThreshold?: number;
  restSpeedThreshold?: number;
  velocity?: number | XY;
  bounciness?: number;
  speed?: number;
  tension?: number;
  friction?: number;
  stiffness?: number;
  damping?: number;
  mass?: number;
}
interface DecayConfig extends DrivenConfig {
  velocity: number | XY;
  deceleration?: number;
}
let defaultEasing: ((value: number) => number) | undefined;
const configError = (message: string): never => {
  throw new RokuHostError("C06_ANIMATION_CONFIG", message);
};
function warnNativeDriver(config?: NativeDriverConfig): void {
  if (config?.useNativeDriver)
    warnOnce(
      "animated-native-driver",
      "RNR_JS_ANIMATION_DRIVER",
      "Roku samples Animated values on the JavaScript thread.",
    );
}
function target(toValue: unknown): number {
  if (typeof toValue !== "number")
    return configError(
      "toValue must be a number; following another Animated value is not supported",
    );
  return toValue;
}
/** One value driven by one animation, with upstream's `delay`, `onComplete`,
 * `stop` and `reset` behavior. */
function driven(
  value: Value,
  config: DrivenConfig,
  create: (done: (finished: boolean) => void) => Animation,
): CompositeAnimation {
  return {
    start(callback) {
      warnNativeDriver(config);
      const report = (finished: boolean) => {
        notifyAnimationEnd(config.onComplete, { finished });
        notifyAnimationEnd(callback, { finished });
      };
      const animation = create(report);
      value.mutable.value = config.delay ? withDelay(config.delay, animation) : animation;
    },
    stop() {
      value.stopAnimation();
    },
    reset() {
      value.resetAnimation();
    },
  };
}
/** Animates both axes of a `ValueXY`, splitting `{x, y}` config entries. */
function axes<C extends object>(
  value: ValueXY,
  config: C,
  make: (axis: Value, config: C) => CompositeAnimation,
): CompositeAnimation {
  const configX = { ...config } as Record<string, unknown>,
    configY = { ...config } as Record<string, unknown>;
  for (const [key, item] of Object.entries(config)) {
    if (item && typeof item === "object" && "x" in item && "y" in item) {
      configX[key] = item.x;
      configY[key] = item.y;
    }
  }
  return parallel([make(value.x, configX as C), make(value.y, configY as C)], {
    stopTogether: false,
  });
}
export function timing(value: Value | ValueXY | Color, config: TimingConfig): CompositeAnimation {
  if (value instanceof ValueXY) return axes(value, config, timing);
  if (value instanceof Color) return channels(value, config, timing);
  return driven(value, config, (done) => {
    const to = target(config.toValue);
    return withTiming(
      to,
      {
        duration: config.duration ?? 500,
        easing: config.easing ?? (defaultEasing ??= Easing.inOut(Easing.ease)),
      },
      done,
    );
  });
}
function springFromConfig(config: SpringConfig, done: (finished: boolean) => void): Animation {
  const physical =
      config.stiffness !== undefined || config.damping !== undefined || config.mass !== undefined,
    eased = config.bounciness !== undefined || config.speed !== undefined,
    origami = config.tension !== undefined || config.friction !== undefined;
  if (+physical + +eased + +origami > 1)
    configError(
      "You can define one of bounciness/speed, tension/friction, or stiffness/damping/mass, but not more than one",
    );
  let stiffness: number, damping: number, mass: number;
  if (physical) {
    stiffness = config.stiffness ?? 100;
    damping = config.damping ?? 10;
    mass = config.mass ?? 1;
  } else {
    const converted = eased
      ? springFromBouncinessAndSpeed(config.bounciness ?? 8, config.speed ?? 12)
      : springFromTensionAndFriction(config.tension ?? 40, config.friction ?? 7);
    ({ stiffness, damping } = converted);
    mass = 1;
  }
  if (!(stiffness > 0)) configError("Stiffness value must be greater than 0");
  if (!(damping > 0)) configError("Damping value must be greater than 0");
  if (!(mass > 0)) configError("Mass value must be greater than 0");
  return {
    kind: "spring",
    useElapsedTime: config.useNativeDriver,
    to: target(config.toValue),
    stiffness,
    damping,
    mass,
    velocity: typeof config.velocity === "number" ? config.velocity : 0,
    overshootClamping: config.overshootClamping ?? false,
    restDisplacementThreshold: config.restDisplacementThreshold ?? 0.001,
    restSpeedThreshold: config.restSpeedThreshold ?? 0.001,
    callback: (finished) => done(finished),
  };
}
function spring(value: Value | ValueXY | Color, config: SpringConfig): CompositeAnimation {
  if (value instanceof ValueXY) return axes(value, config, spring);
  if (value instanceof Color) return channels(value, config, spring);
  return driven(value, config, (done) => springFromConfig(config, done));
}
function decay(value: Value | ValueXY | Color, config: DecayConfig): CompositeAnimation {
  if (value instanceof ValueXY) return axes(value, config, decay);
  if (value instanceof Color) return configError("Decay does not animate a color");
  return driven(value, config, (done) => {
    const deceleration = config.deceleration ?? 0.998;
    if (!(deceleration >= 0 && deceleration < 1))
      configError("Decay deceleration must be at least 0 and less than 1");
    if (typeof config.velocity !== "number") configError("Decay velocity must be a number");
    return {
      kind: "decay",
      velocity: config.velocity as number,
      deceleration,
      callback: (finished) => done(finished),
    };
  });
}
function parallel(
  animations: CompositeAnimation[],
  options: { stopTogether?: boolean } = {},
): CompositeAnimation {
  const stopTogether = options.stopTogether !== false,
    ended: boolean[] = [];
  let doneCount = 0;
  const result: CompositeAnimation = {
    start(callback) {
      if (doneCount === animations.length) {
        notifyAnimationEnd(callback, { finished: true });
        return;
      }
      ended.length = 0;
      animations.forEach((animation, index) => {
        animation.start((end) => {
          ended[index] = true;
          doneCount++;
          if (doneCount === animations.length) {
            doneCount = 0;
            notifyAnimationEnd(callback, end);
            return;
          }
          if (!end.finished && stopTogether) result.stop();
        });
      });
    },
    stop() {
      animations.forEach((animation, index) => {
        if (!ended[index]) animation.stop();
        ended[index] = true;
      });
    },
    reset() {
      animations.forEach((animation, index) => {
        animation.reset();
        ended[index] = false;
        doneCount = 0;
      });
    },
  };
  return result;
}
function sequence(animations: CompositeAnimation[]): CompositeAnimation {
  let current = 0;
  return {
    start(callback) {
      const onComplete = (result: { finished: boolean }) => {
        if (!result.finished) {
          notifyAnimationEnd(callback, result);
          return;
        }
        if (++current === animations.length) {
          // Starting again without a reset begins from the first animation.
          current = 0;
          notifyAnimationEnd(callback, result);
          return;
        }
        animations[current].start(onComplete);
      };
      if (!animations.length) notifyAnimationEnd(callback, { finished: true });
      else animations[current].start(onComplete);
    },
    stop() {
      if (current < animations.length) animations[current].stop();
    },
    reset() {
      animations.forEach((animation, index) => {
        if (index <= current) animation.reset();
      });
      current = 0;
    },
  };
}
/** Waits `time` milliseconds, then reports `{finished: true}`. */
function delay(time: number): CompositeAnimation {
  return timing(new Value(0), { toValue: 0, delay: time, duration: 0 });
}
/** Starts each animation `time` milliseconds after the one before it. */
function stagger(time: number, animations: CompositeAnimation[]): CompositeAnimation {
  return parallel(animations.map((animation, index) => sequence([delay(time * index), animation])));
}
/** Repeats `animation` `iterations` times (forever by default). */
function loop(
  animation: CompositeAnimation,
  {
    iterations = -1,
    resetBeforeIteration = true,
  }: { iterations?: number; resetBeforeIteration?: boolean } = {},
): CompositeAnimation {
  let isFinished = false,
    iterationsSoFar = 0;
  let queued:
    { timer: ReturnType<typeof setTimeout>; callback: EndCallback | undefined } | undefined;
  const takeQueued = () => {
    const previous = queued;
    queued = undefined;
    if (previous) clearTimeout(previous.timer);
    return previous;
  };
  return {
    start(callback) {
      const previous = takeQueued();
      if (previous) notifyAnimationEnd(previous.callback, { finished: false });
      const restart = (result: { finished: boolean } = { finished: true }): void => {
        if (isFinished || iterationsSoFar === iterations || result.finished === false) {
          notifyAnimationEnd(callback, result);
          return;
        }
        iterationsSoFar++;
        if (resetBeforeIteration) animation.reset();
        let starting = true;
        try {
          animation.start((end) => {
            if (!starting || !end.finished || isFinished || iterationsSoFar === iterations) {
              restart(end);
              return;
            }
            // An animation such as timing with duration 0 can finish in start().
            // Let the next iteration run in a later turn without growing the JS stack.
            const timer = setTimeout(() => {
              if (queued?.timer !== timer) return;
              queued = undefined;
              restart(end);
            }, 16);
            queued = { timer, callback };
          });
        } finally {
          starting = false;
        }
      };
      if (!animation || iterations === 0) notifyAnimationEnd(callback, { finished: true });
      else restart();
    },
    stop() {
      isFinished = true;
      const previous = takeQueued();
      if (previous) notifyAnimationEnd(previous.callback, { finished: false });
      else animation.stop();
    },
    reset() {
      takeQueued();
      iterationsSoFar = 0;
      isFinished = false;
      animation.reset();
    },
  };
}
const read = (value: AnimatedNode | number) =>
  value instanceof AnimatedNode ? value.read() : value;
const binary = (
  left: AnimatedNode | number,
  right: AnimatedNode | number,
  operation: (a: number, b: number) => number,
) =>
  new AnimatedNode(
    () => operation(read(left), read(right)),
    [left, right].filter((value): value is AnimatedNode => value instanceof AnimatedNode),
  );
type EventListener = (...values: unknown[]) => void;
type EventOptions = { listener?: EventListener; useNativeDriver?: boolean };
function event(mapping: readonly unknown[], options: EventOptions = {}) {
  const assign = (map: unknown, value: unknown): void => {
    if (map instanceof Value) {
      if (typeof value !== "number")
        throw new RokuHostError("C06_ANIMATED_EVENT", "Animated event values must be numeric");
      map.setValue(value);
    } else if (map && typeof map === "object")
      for (const [key, child] of Object.entries(map))
        assign(child, (value as Record<string, unknown> | null)?.[key]);
  };
  return (...values: unknown[]) => {
    mapping.forEach((map, index) => assign(map, values[index]));
    options.listener?.(...values);
  };
}
class AnimatedEvent {
  readonly __isNative = false;
  private readonly listeners = new Set<EventListener>();
  private readonly handler: EventListener;
  constructor(mapping: readonly unknown[], options: EventOptions = {}) {
    const dispatch = event(mapping, options);
    this.handler = (...values) => {
      dispatch(...values);
      for (const listener of [...this.listeners]) listener(...values);
    };
    warnNativeDriver(options);
  }
  __getHandler() {
    return this.handler;
  }
  __addListener(listener: EventListener) {
    this.listeners.add(listener);
  }
  __removeListener(listener: EventListener) {
    this.listeners.delete(listener);
  }
}
function forkEvent(
  source: EventListener | AnimatedEvent | null | undefined,
  listener: EventListener,
) {
  if (!source) return listener;
  if (source instanceof AnimatedEvent) {
    source.__addListener(listener);
    return source;
  }
  return (...values: unknown[]) => {
    source(...values);
    listener(...values);
  };
}
function diffClamp(node: AnimatedNode, min: number, max: number) {
  let previous = node.read(),
    result = previous;
  return new AnimatedNode(() => {
    const value = node.read();
    const delta = value - previous;
    previous = value;
    result = Math.min(max, Math.max(min, result + delta));
    return result;
  }, [node]);
}
/** React Native feeds an Animated value from a view's scroll or other event on the native
 * thread, with no JavaScript in between. Roku has no such thread, so the values it maps stay
 * where they are, and the view's own `onScroll` is the way to read the offset. */
function attachNativeEvent(
  _view: unknown,
  _eventName: string,
  _argMapping: readonly unknown[],
): { detach(): void } {
  degraded(
    "C06_ANIMATED_EVENT",
    "Animated.attachNativeEvent does nothing on Roku; the mapped values are not updated by the view's events. Use onScroll with Animated.event.",
    "C06_ANIMATED_EVENT:attachNativeEvent",
  );
  return { detach() {} };
}
export const subtract = (a: AnimatedNode | number, b: AnimatedNode | number) =>
  binary(a, b, (x, y) => x - y);
export const multiply = (a: AnimatedNode | number, b: AnimatedNode | number) =>
  binary(a, b, (x, y) => x * y);

export const Animated = /* @__PURE__ */ Object.freeze({
  Node: AnimatedNode,
  Interpolation: AnimatedInterpolation,
  Event: AnimatedEvent,
  forkEvent,
  unforkEvent(source: EventListener | AnimatedEvent | null | undefined, listener: EventListener) {
    if (source instanceof AnimatedEvent) source.__removeListener(listener);
  },
  modulo: (a: AnimatedNode, modulus: number) =>
    binary(a, modulus, (value, mod) => ((value % mod) + mod) % mod),
  diffClamp,
  Value,
  ValueXY,
  Color,
  createAnimatedComponent,
  View: /* @__PURE__ */ nativeAnimatedView(),
  Text: /* @__PURE__ */ createAnimatedComponent(Text),
  Image: /* @__PURE__ */ createAnimatedComponent(Image),
  ScrollView: /* @__PURE__ */ createAnimatedComponent(ScrollView),
  FlatList: /* @__PURE__ */ createAnimatedComponent(
    FlatList as never,
  ) as unknown as typeof FlatList,
  SectionList: /* @__PURE__ */ createAnimatedComponent(
    SectionList as never,
  ) as unknown as typeof SectionList,
  timing,
  parallel,
  sequence,
  event,
  attachNativeEvent,
  add: (a: AnimatedNode | number, b: AnimatedNode | number) => binary(a, b, (x, y) => x + y),
  subtract,
  multiply,
  divide: (a: AnimatedNode | number, b: AnimatedNode | number) =>
    binary(a, b, (x, y) => {
      // React Native logs "Detected division by zero in AnimatedDivision" and goes on with
      // the quotient, which no native prop can use; Roku goes on with 0.
      if (!y) {
        degraded(
          "C06_ANIMATION_VALUE",
          "Animated.divide divided by zero; the quotient is 0.",
          "C06_ANIMATION_VALUE:divide",
        );
        return 0;
      }
      return x / y;
    }),
  spring,
  decay,
  loop,
  delay,
  stagger,
});
