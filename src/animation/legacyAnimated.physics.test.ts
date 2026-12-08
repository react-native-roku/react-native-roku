import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Animated, Value, ValueXY } from "./legacyAnimated";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const frames = (ms: number) => vi.advanceTimersByTimeAsync(ms);
function record(value: Value) {
  const seen: number[] = [value.__getValue()];
  value.addListener(({ value: next }) => seen.push(next));
  return seen;
}
// The closed-form underdamped spring from react-native's SpringAnimation.
function upstreamSpring(
  t: number,
  from: number,
  to: number,
  stiffness: number,
  damping: number,
  mass = 1,
  velocity = 0,
) {
  const zeta = damping / (2 * Math.sqrt(stiffness * mass)),
    omega0 = Math.sqrt(stiffness / mass),
    omega1 = omega0 * Math.sqrt(1 - zeta * zeta),
    x0 = to - from,
    v0 = -velocity,
    envelope = Math.exp(-zeta * omega0 * t);
  return (
    to -
    envelope *
      (((v0 + zeta * omega0 * x0) / omega1) * Math.sin(omega1 * t) + x0 * Math.cos(omega1 * t))
  );
}

describe("Animated.spring", () => {
  it("follows the damped oscillator and settles exactly at the target", async () => {
    const value = new Value(0),
      done = vi.fn();
    Animated.spring(value, { toValue: 100, stiffness: 100, damping: 10, mass: 1 }).start(done);
    await frames(96);
    expect(value.__getValue()).toBeCloseTo(upstreamSpring(0.096, 0, 100, 100, 10), 6);
    expect(done).not.toHaveBeenCalled();
    await frames(8000);
    expect(value.__getValue()).toBe(100);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("catches native-driver springs up after a blocked frame while preserving JS spring timing", async () => {
    const native = new Value(0),
      js = new Value(0);
    const done = vi.fn();
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
      const config = { toValue: 1, stiffness: 100, damping: 10 };
      Animated.spring(native, { ...config, useNativeDriver: true }).start(done);
      Animated.spring(js, { ...config, useNativeDriver: false }).start();
      now.mockReturnValue(500);
      await frames(16);
      expect(native.__getValue()).toBeCloseTo(upstreamSpring(0.5, 0, 1, 100, 10), 6);
      expect(js.__getValue()).toBeCloseTo(upstreamSpring(0.064, 0, 1, 100, 10), 6);
      now.mockReturnValue(4000);
      await frames(16);
      expect(native.__getValue()).toBe(1);
      expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    } finally {
      js.stopAnimation();
      native.stopAnimation();
      now.mockRestore();
    }
  });

  it("ends a clamped native-driver spring even if a stalled frame missed the crossing", async () => {
    const value = new Value(0);
    const done = vi.fn();
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
      Animated.spring(value, {
        toValue: 1,
        stiffness: 100,
        damping: 1,
        useNativeDriver: true,
        overshootClamping: true,
      }).start(done);
      now.mockReturnValue(630);
      await frames(16);
      expect(value.__getValue()).toBe(1);
      expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    } finally {
      value.stopAnimation();
      now.mockRestore();
    }
  });

  it("overshoots without clamping and never passes the target with overshootClamping", async () => {
    const loose = new Value(0),
      clamped = new Value(0),
      looseSeen = record(loose),
      clampedSeen = record(clamped),
      done = vi.fn();
    const config = { toValue: 100, stiffness: 300, damping: 6 };
    Animated.spring(loose, config).start();
    Animated.spring(clamped, { ...config, overshootClamping: true }).start(done);
    await frames(4000);
    expect(Math.max(...looseSeen)).toBeGreaterThan(105);
    expect(Math.max(...clampedSeen)).toBe(100);
    expect(clampedSeen.at(-1)).toBe(100);
    expect(clamped.__getValue()).toBe(100);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    // Clamping ends the animation at the first crossing, well before the loose one settles.
    expect(clampedSeen.length).toBeLessThan(looseSeen.length);
  });

  it("clamps in the downward direction too", async () => {
    const value = new Value(100),
      seen = record(value);
    Animated.spring(value, {
      toValue: 0,
      stiffness: 300,
      damping: 6,
      overshootClamping: true,
    }).start();
    await frames(4000);
    expect(Math.min(...seen)).toBe(0);
    expect(value.__getValue()).toBe(0);
  });

  it("converts tension/friction and bounciness/speed to the same stiffness and damping as upstream", async () => {
    const origami = new Value(0),
      physical = new Value(0);
    Animated.spring(origami, { toValue: 1, tension: 40, friction: 7 }).start();
    Animated.spring(physical, { toValue: 1, stiffness: 230.2, damping: 22 }).start();
    // Defaults are tension 40 and friction 7.
    const defaults = new Value(0);
    Animated.spring(defaults, { toValue: 1 }).start();
    await frames(160);
    expect(origami.__getValue()).toBeCloseTo(physical.__getValue(), 9);
    expect(defaults.__getValue()).toBeCloseTo(physical.__getValue(), 9);
    const bouncy = new Value(0);
    Animated.spring(bouncy, { toValue: 1, bounciness: 8, speed: 12 }).start();
    await frames(8000);
    expect(bouncy.__getValue()).toBe(1);
    expect(origami.__getValue()).toBe(1);
  });

  it("bounciness 0 settles without crossing the target and higher bounciness crosses it", async () => {
    const flat = new Value(0),
      lively = new Value(0),
      flatSeen = record(flat),
      livelySeen = record(lively);
    Animated.spring(flat, { toValue: 1, bounciness: 0 }).start();
    Animated.spring(lively, { toValue: 1, bounciness: 20 }).start();
    await frames(8000);
    expect(Math.max(...flatSeen)).toBeLessThanOrEqual(1.0001);
    expect(Math.max(...livelySeen)).toBeGreaterThan(1.05);
  });

  it("uses the initial velocity and the rest thresholds", async () => {
    const still = new Value(0),
      pushed = new Value(0);
    Animated.spring(still, { toValue: 0 }).start();
    Animated.spring(pushed, { toValue: 0, velocity: 300 }).start();
    await frames(48);
    expect(still.__getValue()).toBe(0);
    expect(pushed.__getValue()).toBeGreaterThan(1);
    const early = new Value(0),
      done = vi.fn();
    Animated.spring(early, {
      toValue: 10,
      restDisplacementThreshold: 5,
      restSpeedThreshold: 1000,
    }).start(done);
    await frames(2000);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(early.__getValue()).toBe(10);
  });

  it("finishes at once when it starts at its target at rest", () => {
    const value = new Value(5),
      done = vi.fn();
    Animated.spring(value, { toValue: 5 }).start(done);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("carries a running spring's speed into the spring that replaces it", async () => {
    const run = async (carry: boolean) => {
      const value = new Value(0);
      Animated.spring(value, { toValue: 100, stiffness: 200, damping: 10 }).start();
      await frames(96);
      if (!carry) value.stopAnimation();
      Animated.spring(value, { toValue: 0, stiffness: 200, damping: 10 }).start();
      await frames(48);
      const result = value.__getValue();
      value.stopAnimation();
      return result;
    };
    const carried = await run(true),
      fresh = await run(false);
    expect(Math.abs(carried - fresh)).toBeGreaterThan(1);
  });

  it("waits for delay, reports an interrupted animation as unfinished and resets", async () => {
    const value = new Value(2),
      done = vi.fn();
    const animation = Animated.spring(value, { toValue: 10, delay: 100 });
    animation.start(done);
    await frames(96);
    expect(value.__getValue()).toBe(2);
    await frames(64);
    expect(value.__getValue()).toBeGreaterThan(2);
    animation.stop();
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: false });
    const stoppedAt = value.__getValue();
    await frames(500);
    expect(value.__getValue()).toBe(stoppedAt);
    animation.reset();
    expect(value.__getValue()).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
    const early = vi.fn();
    const delayed = Animated.spring(value, { toValue: 10, delay: 100 });
    delayed.start(early);
    delayed.stop();
    expect(early).toHaveBeenCalledExactlyOnceWith({ finished: false });
  });

  it("calls onComplete as well as the start callback", async () => {
    const value = new Value(0),
      onComplete = vi.fn(),
      done = vi.fn();
    Animated.spring(value, { toValue: 1, onComplete }).start(done);
    await frames(8000);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
  });

  it("rejects conflicting or invalid configuration and values it cannot follow", () => {
    const value = new Value(0);
    expect(() =>
      Animated.spring(value, { toValue: 1, tension: 1, stiffness: 100 }).start(),
    ).toThrow(/one of bounciness\/speed/);
    expect(() => Animated.spring(value, { toValue: 1, speed: 1, friction: 3 }).start()).toThrow(
      /C06_ANIMATION_CONFIG/,
    );
    expect(() => Animated.spring(value, { toValue: 1, stiffness: 0 }).start()).toThrow(/Stiffness/);
    expect(() => Animated.spring(value, { toValue: 1, damping: -1 }).start()).toThrow(/Damping/);
    expect(() => Animated.spring(value, { toValue: 1, mass: 0 }).start()).toThrow(/Mass/);
    expect(() =>
      Animated.spring(value, { toValue: new Value(1) as unknown as number }).start(),
    ).toThrow(/toValue must be a number/);
  });
});

describe("Animated.decay", () => {
  it("slows exponentially and stops once a frame moves less than 0.1", async () => {
    const value = new Value(10),
      done = vi.fn();
    Animated.decay(value, { velocity: 1 }).start(done);
    await frames(96);
    expect(value.__getValue()).toBeCloseTo(10 + (1 / 0.002) * (1 - Math.exp(-0.002 * 96)), 6);
    expect(done).not.toHaveBeenCalled();
    await frames(60_000);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    // The limit is from + velocity / (1 - deceleration).
    expect(value.__getValue()).toBeGreaterThan(10 + 500 - 3);
    expect(value.__getValue()).toBeLessThan(10 + 500);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("honors deceleration, negative velocity and a stop", async () => {
    const fast = new Value(0),
      slow = new Value(0),
      reverse = new Value(0);
    Animated.decay(fast, { velocity: 1, deceleration: 0.99 }).start();
    Animated.decay(slow, { velocity: 1, deceleration: 0.999 }).start();
    const stopping = Animated.decay(reverse, { velocity: -2 }),
      done = vi.fn();
    stopping.start(done);
    await frames(64);
    expect(reverse.__getValue()).toBeLessThan(-100);
    stopping.stop();
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: false });
    await frames(60_000);
    expect(fast.__getValue()).toBeGreaterThan(95);
    expect(fast.__getValue()).toBeLessThan(100);
    expect(slow.__getValue()).toBeGreaterThan(990);
  });

  it("ends within a couple of frames when there is no velocity", async () => {
    const value = new Value(3),
      done = vi.fn();
    Animated.decay(value, { velocity: 0 }).start(done);
    await frames(48);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(value.__getValue()).toBe(3);
  });

  it("rejects a deceleration of 1 or more", () => {
    expect(() => Animated.decay(new Value(0), { velocity: 1, deceleration: 1 }).start()).toThrow(
      /deceleration/,
    );
  });
});

describe("ValueXY", () => {
  it("reads, offsets, resets and notifies like two values", () => {
    const xy = new ValueXY({ x: 1, y: 2 }),
      listener = vi.fn();
    expect(xy.__getValue()).toEqual({ x: 1, y: 2 });
    const id = xy.addListener(listener);
    xy.setValue({ x: 5, y: 6 });
    expect(listener).toHaveBeenLastCalledWith({ x: 5, y: 6 });
    xy.setOffset({ x: 10, y: 20 });
    expect(xy.__getValue()).toEqual({ x: 15, y: 26 });
    xy.flattenOffset();
    expect(xy.__getValue()).toEqual({ x: 15, y: 26 });
    xy.extractOffset();
    expect(xy.x.__getValue()).toBe(15);
    expect(xy.getLayout()).toEqual({ left: xy.x, top: xy.y });
    expect(xy.getTranslateTransform()).toEqual([{ translateX: xy.x }, { translateY: xy.y }]);
    xy.removeListener(id);
    listener.mockClear();
    xy.setValue({ x: 0, y: 0 });
    expect(listener).not.toHaveBeenCalled();
    // Reset restores the starting value and leaves the offset alone, as upstream does.
    xy.resetAnimation();
    expect(xy.__getValue()).toEqual({ x: 16, y: 28 });
    xy.setOffset({ x: 0, y: 0 });
    expect(xy.__getValue()).toEqual({ x: 1, y: 2 });
    expect(new ValueXY().__getValue()).toEqual({ x: 0, y: 0 });
    const shared = new Value(4);
    expect(new ValueXY({ x: shared, y: 9 }).x).toBe(shared);
  });

  it("animates both axes together with timing, spring and decay", async () => {
    const xy = new ValueXY({ x: 0, y: 0 }),
      done = vi.fn();
    Animated.timing(xy, { toValue: { x: 10, y: -20 }, duration: 100, easing: (t) => t }).start(
      done,
    );
    await frames(48);
    expect(xy.x.__getValue()).toBeCloseTo(4.8);
    expect(xy.y.__getValue()).toBeCloseTo(-9.6);
    await frames(100);
    expect(xy.__getValue()).toEqual({ x: 10, y: -20 });
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    const springDone = vi.fn();
    Animated.spring(xy, { toValue: { x: 0, y: 5 }, velocity: { x: 0, y: 0 } }).start(springDone);
    await frames(8000);
    expect(xy.__getValue()).toEqual({ x: 0, y: 5 });
    expect(springDone).toHaveBeenCalledExactlyOnceWith({ finished: true });
    Animated.decay(xy, { velocity: { x: 1, y: -1 } }).start();
    await frames(60_000);
    expect(xy.x.__getValue()).toBeGreaterThan(400);
    expect(xy.y.__getValue()).toBeLessThan(-400);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops both axes and reports an unfinished animation", async () => {
    const xy = new ValueXY(),
      animation = Animated.timing(xy, { toValue: { x: 10, y: 10 }, duration: 100 }),
      done = vi.fn();
    animation.start(done);
    await frames(32);
    animation.stop();
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: false });
    const stopped = xy.__getValue();
    await frames(200);
    expect(xy.__getValue()).toEqual(stopped);
    const callback = vi.fn();
    xy.stopAnimation(callback);
    expect(callback).toHaveBeenCalledWith(stopped);
  });
});
