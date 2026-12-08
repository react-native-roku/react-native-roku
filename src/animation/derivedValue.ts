import { RokuHostError } from "../scene/sceneGraph.types";
import {
  collectValues,
  isAnimation,
  makeMutable,
  type Animation,
  type MutableValue,
} from "./sharedValue";

function sameAnimationShape(left: Animation, right: Animation): boolean {
  if (left.kind !== right.kind) return false;
  switch (left.kind) {
    case "timing": {
      const next = right as typeof left;
      return Object.is(left.to, next.to) && left.duration === next.duration;
    }
    case "spring": {
      const next = right as typeof left;
      return (
        Object.is(left.to, next.to) &&
        left.stiffness === next.stiffness &&
        left.damping === next.damping &&
        left.mass === next.mass &&
        left.velocity === next.velocity &&
        left.overshootClamping === next.overshootClamping &&
        left.restDisplacementThreshold === next.restDisplacementThreshold &&
        left.restSpeedThreshold === next.restSpeedThreshold
      );
    }
    case "decay": {
      const next = right as typeof left;
      return (
        left.velocity === next.velocity &&
        left.deceleration === next.deceleration &&
        left.clamp?.[0] === next.clamp?.[0] &&
        left.clamp?.[1] === next.clamp?.[1]
      );
    }
    case "delay": {
      const next = right as typeof left;
      return left.duration === next.duration && sameAnimationShape(left.animation, next.animation);
    }
    case "repeat": {
      const next = right as typeof left;
      return (
        left.count === next.count &&
        left.reverse === next.reverse &&
        sameAnimationShape(left.animation, next.animation)
      );
    }
    case "sequence": {
      const next = right as typeof left;
      return (
        left.animations.length === next.animations.length &&
        left.animations.every((child, index) => sameAnimationShape(child, next.animations[index]))
      );
    }
  }
}

/** The same data: equal primitives, or arrays and plain objects holding the same data. A derived
 * value that builds a fresh object each time it runs (`{ negative: [0, 1], positive: [2, 3] }`) is
 * not a new value when nothing in it changed. Reanimated runs a derived value again only when
 * what it reads changes, but React commits run it each render here, so a reaction that sets state
 * from such an object would render, run it again and loop (React error 185). */
export function sameData(left: unknown, right: unknown, depth = 4): boolean {
  if (Object.is(left, right)) return true;
  if (depth === 0 || typeof left !== "object" || typeof right !== "object") return false;
  if (left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => sameData(item, right[index], depth - 1));
  }
  const prototype = Object.getPrototypeOf(left);
  if (prototype !== Object.prototype && prototype !== null) return false;
  if (Object.getPrototypeOf(right) !== prototype) return false;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(right, key) &&
      sameData(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
        depth - 1,
      ),
  );
}

/** Keep one admitted clock while callbacks/easing receive committed closures.
 * A changed target, duration or composition admits a new request instead. */
function animationFacade(read: () => Animation): Animation {
  const initial = read();
  switch (initial.kind) {
    case "timing": {
      const current = () => read() as typeof initial;
      return {
        kind: "timing",
        to: initial.to,
        duration: initial.duration,
        easing: (progress) => current().easing(progress),
        callback: (finished, value) => current().callback?.(finished, value),
      };
    }
    case "spring":
    case "decay": {
      // The physics stays as admitted; the callback is the latest committed one.
      const current = () => read() as typeof initial;
      return { ...initial, callback: (finished, value) => current().callback?.(finished, value) };
    }
    case "delay":
      return {
        kind: "delay",
        duration: initial.duration,
        animation: animationFacade(() => (read() as typeof initial).animation),
      };
    case "repeat":
      return {
        kind: "repeat",
        count: initial.count,
        reverse: initial.reverse,
        animation: animationFacade(() => (read() as typeof initial).animation),
        callback: (finished) => (read() as typeof initial).callback?.(finished),
      };
    case "sequence":
      return {
        kind: "sequence",
        animations: initial.animations.map((_, index) =>
          animationFacade(() => (read() as typeof initial).animations[index]),
        ),
      };
  }
}

/** Private JS mapper: React commits publish closures; actual shared reads own
 * subscriptions. Render-time/retired callbacks never install mapper state. */
export function createDerivedMapper<T>(initial: T) {
  const value = makeMutable(initial);
  const subscriptions = new Map<MutableValue<unknown>, () => void>();
  let active = false,
    updating = false,
    pending = false,
    applied = false;
  let updater: (() => T | Animation) | undefined;
  let previous: T | Animation;
  let slot: { current: Animation } | undefined;
  const apply = () => {
    const next = collectValues(updater!);
    if (next.dependencies.has(value as MutableValue<unknown>))
      throw new RokuHostError(
        "C06_ANIMATION_CYCLE",
        "Derived values must not depend on themselves",
      );
    for (const [dependency, release] of subscriptions)
      if (!next.dependencies.has(dependency)) {
        release();
        subscriptions.delete(dependency);
      }
    for (const dependency of next.dependencies)
      if (!subscriptions.has(dependency))
        subscriptions.set(dependency, dependency.subscribe(update));
    if (isAnimation(next.value)) {
      if (slot && sameAnimationShape(slot.current, next.value)) {
        slot.current = next.value;
        previous = next.value;
        return;
      }
      const request = { current: next.value };
      slot = request;
      previous = next.value;
      applied = true;
      value.value = animationFacade(() => request.current);
    } else if (!applied || !sameData(previous, next.value)) {
      slot = undefined;
      previous = next.value;
      applied = true;
      value.value = next.value;
    }
  };
  function update() {
    if (!active || !updater) return;
    if (updating) {
      pending = true;
      return;
    }
    updating = true;
    try {
      let passes = 0;
      do {
        pending = false;
        apply();
        if (++passes > 100)
          throw new RokuHostError("C06_ANIMATION_CYCLE", "Derived updates cannot stabilize");
      } while (active && pending);
    } finally {
      updating = false;
    }
  }
  return {
    value,
    mount() {
      active = true;
      return () => {
        active = false;
        pending = false;
        for (const release of subscriptions.values()) release();
        subscriptions.clear();
        applied = false;
        slot = undefined;
        value.cancel();
      };
    },
    commit(next: () => T | Animation) {
      if (!active) return;
      updater = next;
      update();
    },
  };
}
