import { RokuHostError } from "../scene/sceneGraph.types";
import { rokuColor } from "../react-native/styleSheet";
import { animationClock, type AnimationClock } from "./clock";
import { decayStep, springStep } from "./physics";
import { degraded, warnOnce } from "../host/degrade";

export type Animatable = number | string;
export interface SpringAnimation {
  readonly kind: "spring";
  /** A requested native animation follows display time across stalled JS frames. */
  readonly useElapsedTime?: boolean;
  readonly to: number;
  readonly stiffness: number;
  readonly damping: number;
  readonly mass: number;
  /** Initial velocity in units per second. */
  readonly velocity: number;
  readonly overshootClamping: boolean;
  readonly restDisplacementThreshold: number;
  readonly restSpeedThreshold: number;
  readonly callback?: (finished: boolean, value: Animatable) => void;
}
export interface DecayAnimation {
  readonly kind: "decay";
  /** Initial velocity in units per millisecond. */
  readonly velocity: number;
  readonly deceleration: number;
  /** The value stops at these bounds instead of continuing past them. */
  readonly clamp?: readonly [min: number, max: number];
  readonly callback?: (finished: boolean, value: Animatable) => void;
}
export type Animation =
  | SpringAnimation
  | DecayAnimation
  | {
      readonly kind: "timing";
      readonly to: Animatable;
      readonly duration: number;
      readonly easing: (value: number) => number;
      readonly callback?: (finished: boolean, value: Animatable) => void;
    }
  | {
      readonly kind: "delay";
      readonly duration: number;
      readonly animation: Animation;
    }
  | { readonly kind: "sequence"; readonly animations: readonly Animation[] }
  | {
      readonly kind: "repeat";
      readonly animation: Animation;
      readonly count: number;
      readonly reverse: boolean;
      readonly callback?: (finished: boolean) => void;
    };
export interface SharedValue<T> {
  get value(): T;
  set value(value: T | Animation);
  get(): T;
  set(value: T | Animation | ((previous: T) => T | Animation)): void;
  modify(modifier?: (value: T) => T): void;
  addListener(id: number, listener: (value: T) => void): void;
  removeListener(id: number): void;
}
export interface MutableValue<T> extends SharedValue<T> {
  readonly version: number;
  subscribe(listener: () => void): () => void;
  cancel(): void;
}
let collecting: Set<MutableValue<unknown>> | undefined;
export function collectValues<T>(work: () => T): {
  value: T;
  dependencies: Set<MutableValue<unknown>>;
} {
  const previous = collecting,
    dependencies = new Set<MutableValue<unknown>>();
  collecting = dependencies;
  try {
    return { value: work(), dependencies };
  } finally {
    collecting = previous;
  }
}
export function isAnimation(value: unknown): value is Animation {
  return (
    !!value &&
    typeof value === "object" &&
    "kind" in value &&
    ["timing", "spring", "decay", "delay", "sequence", "repeat"].includes(String(value.kind))
  );
}
function mix(from: Animatable, to: Animatable, progress: number): Animatable {
  if (progress >= 1) return to;
  if (typeof from === "number" && typeof to === "number") return from + (to - from) * progress;
  if (typeof from === "string" && typeof to === "string") {
    const left = /^(-?\d+(?:\.\d+)?)(%|px|deg|rad)?$/.exec(from),
      right = /^(-?\d+(?:\.\d+)?)(%|px|deg|rad)?$/.exec(to);
    if (left && right && left[2] === right[2])
      return `${Number(left[1]) + (Number(right[1]) - Number(left[1])) * progress}${left[2] ?? ""}`;
    try {
      const a = Number(rokuColor(from)),
        b = Number(rokuColor(to));
      let result = 0;
      for (const shift of [24, 16, 8, 0])
        result =
          result * 256 +
          Math.round(
            ((a >>> shift) & 255) + (((b >>> shift) & 255) - ((a >>> shift) & 255)) * progress,
          );
      return `#${result.toString(16).padStart(8, "0")}`;
    } catch {
      /* Report the actual unsupported interpolation below. */
    }
  }
  throw new RokuHostError(
    "C06_ANIMATION_VALUE",
    `Cannot interpolate ${String(from)} to ${String(to)}`,
  );
}
/** One stage of a running animation. A step with an infinite duration (spring,
 * decay) ends when its `sample` sets `settled`; `velocity` lets a replacement
 * spring carry the motion over. */
export type Step = {
  duration: number;
  sample: (elapsed: number) => Animatable;
  finish?: (finished: boolean, value: Animatable) => void;
  readonly target: Animatable;
  settled?: boolean;
  velocity?: () => number;
};

const warnAnimationObserver = () =>
  warnOnce(
    "shared-animation-observer",
    "C06_ANIMATION_CALLBACK",
    "A shared-value callback failed. The animation and remaining notifications continue.",
  );

function notifyAnimation<Args extends unknown[]>(
  callback: ((...args: Args) => void) | undefined,
  ...args: Args
): void {
  if (!callback) return;
  try {
    const result: unknown = callback(...args);
    if (result != null && (typeof result === "object" || typeof result === "function"))
      void Promise.resolve(result).catch(warnAnimationObserver);
  } catch {
    warnAnimationObserver();
  }
}

function steps(animation: Animation, initial: Animatable, inherited?: number): Step[] {
  if (animation.kind === "spring") return [springStep(animation, initial, inherited)];
  if (animation.kind === "decay") return [decayStep(animation, initial)];
  if (animation.kind === "timing")
    return [
      {
        duration: animation.duration,
        sample: (elapsed) =>
          mix(
            initial,
            animation.to,
            animation.easing(animation.duration ? Math.min(1, elapsed / animation.duration) : 1),
          ),
        target: animation.to,
        finish: animation.callback,
      },
    ];
  if (animation.kind === "delay") {
    const inner = steps(animation.animation, initial, inherited);
    return [
      {
        duration: animation.duration,
        sample: () => initial,
        target: initial,
        // Stopping during the wait still tells the animation that follows.
        finish: (finished, value) => {
          if (!finished) return inner[0]?.finish?.(false, value);
        },
      },
      ...inner,
    ];
  }
  if (animation.kind === "sequence") {
    const result: Step[] = [];
    let current = initial;
    for (const child of animation.animations) {
      const next = steps(child, current);
      result.push(...next);
      if (next.length) current = next[next.length - 1].target;
    }
    return result;
  }
  // Repetitions are expanded one cycle at a time by the runner, keeping infinite loops bounded.
  return steps(animation.animation, initial);
}
export function makeMutable<T>(
  initial: T,
  clock: AnimationClock = animationClock,
): MutableValue<T> {
  let current = initial,
    version = 0,
    generation = 0,
    cancelRun: (() => void) | undefined,
    liveVelocity: (() => number) | undefined;
  const listeners = new Set<() => void>(),
    identified = new Map<number, (value: T) => void>();
  const publish = (value: T) => {
    if (Object.is(current, value)) return;
    current = value;
    version++;
    const publication = version;
    for (const listener of [...listeners]) {
      if (version !== publication) return;
      listener();
    }
    for (const listener of [...identified.values()]) {
      if (version !== publication) return;
      notifyAnimation(listener, value);
    }
  };
  const mutable: MutableValue<T> = {
    get value(): T {
      collecting?.add(mutable as MutableValue<unknown>);
      return current;
    },
    set value(value: T | Animation) {
      const animating = isAnimation(value);
      const repeat = animating && value.kind === "repeat" ? value : undefined;
      if (
        repeat?.reverse &&
        repeat.count !== 1 &&
        repeat.animation.kind !== "timing" &&
        repeat.animation.kind !== "spring"
      )
        throw new RokuHostError(
          "C06_ANIMATION_REPEAT",
          "Reverse repetition requires a timing or spring animation",
        );
      const request = ++generation;
      // A spring that replaces a running spring keeps its speed.
      const inherited = animating && value.kind === "spring" ? liveVelocity?.() : undefined;
      liveVelocity = undefined;
      const previous = cancelRun;
      cancelRun = undefined;
      previous?.();
      // Cancellation callbacks may synchronously admit a newer request. That
      // request owns the clock; the interrupted setter must not orphan it.
      if (request !== generation) return;
      if (!animating) {
        publish(value);
        return;
      }
      if (typeof current !== "string" && typeof current !== "number")
        throw new RokuHostError(
          "C06_ANIMATION_VALUE",
          "Animated values must be numbers, compatible unit strings, or colors",
        );
      const initialValue = current as Animatable;
      let plan = steps(value, initialValue, inherited),
        index = 0,
        cycle = 0,
        start = clock.now(),
        cycleStart = start,
        frame: unknown,
        canceled = false;
      if (!plan.length) {
        notifyAnimation(repeat?.callback, true);
        return;
      }
      const originalTarget = plan[plan.length - 1].target;
      const stop = () => {
        if (canceled) return;
        canceled = true;
        if (frame != null) clock.cancel(frame);
        notifyAnimation(plan[index]?.finish, false, current as Animatable);
        notifyAnimation(repeat?.callback, false);
      };
      cancelRun = stop;
      const tick = () => {
        if (canceled || request !== generation) return;
        const now = clock.now();
        // A blocked JS turn catches up to time rather than stretching the animation indefinitely.
        let transitions = 0;
        for (;;) {
          while (
            index < plan.length &&
            (plan[index].settled || now - start >= plan[index].duration)
          ) {
            const step = plan[index++];
            publish(step.target as T);
            notifyAnimation(step.finish, true, step.target);
            if (canceled) return;
            start = Number.isFinite(step.duration) ? start + step.duration : now;
            if (
              index === plan.length &&
              repeat &&
              (++cycle, repeat.count <= 0 || cycle < repeat.count)
            ) {
              let next = repeat.animation;
              if (repeat.reverse) {
                const target = cycle % 2 === 1 ? initialValue : originalTarget;
                if (next.kind === "timing") next = { ...next, to: target };
                // A spring always has a numeric origin and target.
                else if (next.kind === "spring") next = { ...next, to: target as number };
              } else {
                publish(initialValue as T);
              }
              if (canceled) return;
              plan = steps(next, current as Animatable);
              index = 0;
              if (start === cycleStart) {
                degraded(
                  "C06_ANIMATION_LOOP",
                  "An immediate animation repeat advances one cycle per frame.",
                );
                start = cycleStart = now;
                frame = clock.request(tick);
                return;
              }
              cycleStart = start;
            }
            if (++transitions >= 10_000 && index < plan.length) {
              frame = clock.request(tick);
              return;
            }
          }
          if (index === plan.length) {
            canceled = true;
            cancelRun = undefined;
            liveVelocity = undefined;
            notifyAnimation(repeat?.callback, true);
            return;
          }
          const step = plan[index],
            sample = step.sample(now - start) as T;
          // A user easing function can replace/cancel this request while sampled.
          if (canceled || request !== generation) return;
          liveVelocity = step.velocity;
          if (step.settled) continue;
          publish(sample);
          if (!canceled) frame = clock.request(tick);
          return;
        }
      };
      tick();
    },
    get version() {
      return version;
    },
    get() {
      return mutable.value;
    },
    set(value) {
      mutable.value =
        typeof value === "function" ? (value as (previous: T) => T | Animation)(current) : value;
    },
    modify(modifier) {
      if (modifier) mutable.value = modifier(current);
    },
    addListener(id, listener) {
      identified.set(id, listener);
    },
    removeListener(id) {
      identified.delete(id);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    cancel() {
      generation++;
      liveVelocity = undefined;
      const cancel = cancelRun;
      cancelRun = undefined;
      cancel?.();
    },
  };
  return mutable;
}
