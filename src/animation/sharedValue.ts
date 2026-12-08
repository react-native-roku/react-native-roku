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
  // Percentage transforms often end at the unitless identity value.
  if (from === 0 && typeof to === "string" && to.endsWith("%")) from = "0%";
  if (to === 0 && typeof from === "string" && from.endsWith("%")) to = "0%";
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

type AnimationStep = Step & { readonly nextFrame?: boolean };
type RepeatCallback = (finished: boolean) => void;
type TimeCursor = { readonly value: Animatable; readonly at: number };
type Resume = (cursor: TimeCursor, ran: boolean) => ScheduledStep | undefined;
interface ScheduledStep {
  readonly step: AnimationStep;
  advance(at: number): ScheduledStep | undefined;
}

function cannotReverse(animation: Extract<Animation, { kind: "repeat" }>): boolean {
  return (
    animation.reverse &&
    animation.count !== 1 &&
    animation.animation.kind !== "timing" &&
    animation.animation.kind !== "spring"
  );
}

function cancelUnstarted(animation: Animation, value: Animatable): void {
  if (animation.kind === "delay") {
    cancelUnstarted(animation.animation, value);
  } else if (animation.kind === "sequence") {
    if (animation.animations.length) cancelUnstarted(animation.animations[0], value);
  } else if (animation.kind === "repeat") {
    cancelUnstarted(animation.animation, value);
    notifyAnimation(animation.callback, false);
  } else {
    notifyAnimation(animation.callback, false, value);
  }
}

function hold(value: Animatable, duration = 0): Step {
  return { duration, sample: () => value, target: value };
}

function scheduleStep(step: AnimationStep, resume: Resume): ScheduledStep {
  return { step, advance: (at) => resume({ value: step.target, at }, true) };
}

/** Build only the active stage. Its continuation supplies the settled value and
 * time to the following stage, including across nested repeats and sequences. */
function scheduleAnimation(
  animation: Animation,
  cursor: TimeCursor,
  repeats: RepeatCallback[],
  resume: Resume,
  inherited?: number,
): ScheduledStep | undefined {
  const initial = cursor.value;
  if (animation.kind === "sequence") {
    let index = 0;
    let ranAny = false;
    const next: Resume = (current, ran) => {
      ranAny ||= ran;
      const child = animation.animations[index++];
      return child ? scheduleAnimation(child, current, repeats, next) : resume(current, ranAny);
    };
    return next(cursor, false);
  }
  if (animation.kind === "delay") {
    return scheduleStep(
      {
        ...hold(initial, animation.duration),
        finish: (finished, value) => {
          if (!finished) cancelUnstarted(animation.animation, value);
        },
      },
      (current) =>
        scheduleAnimation(
          animation.animation,
          current,
          repeats,
          (end) => resume(end, true),
          inherited,
        ),
    );
  }
  if (animation.kind === "repeat") {
    const count = cannotReverse(animation) ? 1 : animation.count;
    if (count !== animation.count)
      warnOnce(
        "nested-reverse-repeat",
        "C06_ANIMATION_REPEAT",
        "Roku cannot reverse this nested animation. It runs one forward pass.",
      );
    const callback = animation.callback;
    if (callback) repeats.push(callback);
    let iteration = 0;
    let next = animation.animation;
    const cycle = (start: TimeCursor): ScheduledStep | undefined =>
      scheduleAnimation(next, start, repeats, (end, ran) => {
        iteration++;
        if (!ran || (count > 0 && iteration >= count)) {
          if (!callback) return resume(end, ran);
          repeats.pop();
          return scheduleStep(
            { ...hold(end.value), finish: (finished) => notifyAnimation(callback, finished) },
            (current) => resume(current, ran),
          );
        }
        const again = (current: TimeCursor) => {
          if (current.at !== start.at) return cycle(current);
          return scheduleStep(
            {
              ...hold(current.value),
              nextFrame: true,
              finish: (finished, value) => {
                if (!finished) cancelUnstarted(next, value);
              },
            },
            cycle,
          );
        };
        if (!animation.reverse) return scheduleStep(hold(initial), again);
        if (animation.animation.kind === "timing")
          next = { ...animation.animation, to: iteration % 2 ? initial : animation.animation.to };
        else if (animation.animation.kind === "spring")
          next = {
            ...animation.animation,
            to: iteration % 2 ? (initial as number) : animation.animation.to,
          };
        return again(end);
      });
    return cycle(cursor);
  }
  const step: Step =
    animation.kind === "spring"
      ? springStep(animation, initial, inherited)
      : animation.kind === "decay"
        ? decayStep(animation, initial)
        : {
            duration: animation.duration,
            sample: (elapsed) =>
              mix(
                initial,
                animation.to,
                animation.easing(
                  animation.duration ? Math.min(1, elapsed / animation.duration) : 1,
                ),
              ),
            target: animation.to,
            finish: animation.callback,
          };
  return scheduleStep(step, resume);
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
  const mutable: MutableValue<T> & { readonly _isReanimatedSharedValue: true } = {
    _isReanimatedSharedValue: true,
    get value(): T {
      collecting?.add(mutable as MutableValue<unknown>);
      return current;
    },
    set value(value: T | Animation) {
      const animating = isAnimation(value);
      if (animating && value.kind === "repeat" && cannotReverse(value))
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
      const repeats: RepeatCallback[] = [];
      let start = clock.now();
      let scheduled = scheduleAnimation(
        value,
        { value: current as Animatable, at: start },
        repeats,
        () => undefined,
        inherited,
      );
      let deferred: AnimationStep | undefined,
        frame: unknown,
        canceled = false;
      if (!scheduled) return;
      const stop = () => {
        if (canceled) return;
        canceled = true;
        if (frame != null) clock.cancel(frame);
        notifyAnimation(scheduled?.step.finish, false, current as Animatable);
        for (const callback of repeats.splice(0).reverse()) notifyAnimation(callback, false);
      };
      cancelRun = stop;
      const tick = () => {
        if (canceled || request !== generation) return;
        const now = clock.now();
        // A blocked JS turn catches up to time rather than stretching the animation indefinitely.
        let transitions = 0;
        while (scheduled) {
          const { step, advance } = scheduled;
          if (step.nextFrame && step !== deferred) {
            degraded(
              "C06_ANIMATION_LOOP",
              "An immediate animation repeat advances one cycle per frame.",
            );
            deferred = step;
            start = now;
            frame = clock.request(tick);
            return;
          }
          if (step.settled || now - start >= step.duration) {
            const finished = step;
            scheduled = undefined;
            publish(finished.target as T);
            notifyAnimation(finished.finish, true, finished.target);
            if (canceled) return;
            start = Number.isFinite(finished.duration) ? start + finished.duration : now;
            scheduled = advance(start);
            if (++transitions >= 10_000 && scheduled) {
              frame = clock.request(tick);
              return;
            }
            continue;
          }
          const sample = step.sample(now - start) as T;
          // A user easing function can replace/cancel this request while sampled.
          if (canceled || request !== generation) return;
          liveVelocity = step.velocity;
          if (step.settled) continue;
          publish(sample);
          if (!canceled) frame = clock.request(tick);
          return;
        }
        canceled = true;
        cancelRun = undefined;
        liveVelocity = undefined;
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
