import { afterEach, describe, expect, it, vi } from "vitest";
import { Easing, makeMutable, withTiming, withRepeat, withSequence, withDelay } from "./motion";
import type { AnimationClock } from "./clock";
import { developmentWarnings } from "../host/degrade.fixture";
const warnings = developmentWarnings();
const spring = {
  kind: "spring",
  to: 1,
  velocity: 0,
  mass: 1,
  overshootClamping: false,
  restDisplacementThreshold: 0.01,
  restSpeedThreshold: 2,
} as const;
class Clock implements AnimationClock {
  time = 0;
  sequence = 0;
  callbacks = new Map<number, () => void>();
  now() {
    return this.time;
  }
  request(callback: () => void) {
    const id = ++this.sequence;
    this.callbacks.set(id, callback);
    return id;
  }
  cancel(handle: unknown) {
    this.callbacks.delete(handle as number);
  }
  advance(time: number) {
    this.time = time;
    const pending = [...this.callbacks.values()];
    this.callbacks.clear();
    pending.forEach((callback) => callback());
  }
}
describe("SceneGraph JS animation execution", () => {
  afterEach(() => vi.useRealTimers());
  it("samples real elapsed time, cancels superseded animations, and reports completion exactly once", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock),
      completions: unknown[] = [];
    value.value = withTiming(1, { duration: 100, easing: Easing.linear }, (finished, current) =>
      completions.push([finished, current]),
    );
    clock.advance(40);
    expect(value.value).toBeCloseTo(0.4);
    value.value = withTiming(0, { duration: 60, easing: Easing.linear }, (finished, current) =>
      completions.push([finished, current]),
    );
    expect(completions).toEqual([[false, 0.4]]);
    clock.advance(70);
    expect(value.value).toBeCloseTo(0.2);
    clock.advance(500);
    expect(value.value).toBe(0);
    expect(completions).toEqual([
      [false, 0.4],
      [true, 0],
    ]);
    expect(clock.callbacks.size).toBe(0);
  });
  it("lets a reentrant cancellation replacement own the only frame and retires it exactly once", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock),
      first = vi.fn(),
      replacement = vi.fn();
    value.value = withTiming(1, { duration: 100, easing: Easing.linear }, (finished, current) => {
      first(finished, current);
      if (!finished)
        value.value = withTiming(3, { duration: 100, easing: Easing.linear }, replacement);
    });
    value.value = withTiming(2, { duration: 100, easing: Easing.linear });
    expect(first).toHaveBeenCalledExactlyOnceWith(false, 0);
    expect(clock.callbacks.size).toBe(1);
    clock.advance(50);
    expect(value.value).toBe(1.5);
    value.cancel();
    expect(replacement).toHaveBeenCalledExactlyOnceWith(false, 1.5);
    expect(clock.callbacks.size).toBe(0);
    clock.advance(200);
    expect(value.value).toBe(1.5);
  });
  it("cannot publish an old sample after an easing function admits a replacement", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock);
    let replaced = false;
    value.value = withTiming(1, {
      duration: 100,
      easing: (progress) => {
        if (progress > 0 && !replaced) {
          replaced = true;
          value.value = withTiming(4, { duration: 100, easing: Easing.linear });
        }
        return progress;
      },
    });
    clock.advance(50);
    expect(value.value).toBe(0);
    expect(clock.callbacks.size).toBe(1);
    clock.advance(100);
    expect(value.value).toBe(2);
    value.cancel();
    expect(clock.callbacks.size).toBe(0);
  });
  it("does not deliver an obsolete publication after a subscriber synchronously replaces it", () => {
    const value = makeMutable(0),
      observed = vi.fn();
    const release = value.subscribe(() => {
      if (value.value === 1) value.value = 2;
    });
    value.addListener(1, observed);
    value.value = 1;
    expect(value.value).toBe(2);
    expect(observed).toHaveBeenCalledExactlyOnceWith(2);
    release();
    value.removeListener(1);
    value.value = 3;
    expect(observed).toHaveBeenCalledTimes(1);
  });
  it("delivers later shared-value notifications through throwing or rejecting listeners", async () => {
    const value = makeMutable(0);
    const failure = new Error("shared value listener failed");
    const observed = vi.fn();
    value.addListener(1, () => {
      if (value.value === 1) throw failure;
    });
    value.addListener(2, (next) => {
      if (next === 2) return Promise.reject(failure);
    });
    value.addListener(3, observed);
    value.value = 1;
    value.value = 2;
    value.value = 3;
    await Promise.resolve();
    expect(observed.mock.calls).toEqual([[1], [2], [3]]);
    expect(warnings.count("C06_ANIMATION_CALLBACK")).toBe(1);
  });
  it("finishes later animation steps and reports cancellation after callback faults", async () => {
    const clock = new Clock();
    const value = makeMutable(0, clock);
    const failure = new Error("animation completion failed");
    const finished = vi.fn();
    value.value = withSequence(
      withTiming(1, { duration: 10 }, () => {
        throw failure;
      }),
      withTiming(2, { duration: 10 }, () => Promise.reject(failure)),
      withTiming(3, { duration: 10 }, finished),
    );
    for (const time of [10, 20, 30]) clock.advance(time);
    expect(value.value).toBe(3);
    expect(finished).toHaveBeenCalledExactlyOnceWith(true, 3);
    expect(clock.callbacks.size).toBe(0);

    const repeatFinished = vi.fn();
    value.value = withRepeat(
      withTiming(4, { duration: 10 }, () => {
        throw failure;
      }),
      2,
      false,
      repeatFinished,
    );
    value.cancel();
    const delayed = vi.fn().mockRejectedValue(failure);
    value.value = withDelay(20, withTiming(5, { duration: 10 }, delayed));
    value.cancel();
    await Promise.resolve();
    expect(repeatFinished).toHaveBeenCalledExactlyOnceWith(false);
    expect(delayed).toHaveBeenCalledExactlyOnceWith(false, 3);
    expect(clock.callbacks.size).toBe(0);
    expect(warnings.count("C06_ANIMATION_CALLBACK")).toBe(1);
  });
  it("handles delays, sequences, finite and infinite reversed repetition without accumulating frames", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock),
      done = vi.fn();
    value.value = withSequence(
      withDelay(20, withTiming(1, { duration: 80, easing: Easing.linear })),
      withTiming(0, { duration: 100, easing: Easing.linear }),
    );
    clock.advance(10);
    expect(value.value).toBe(0);
    clock.advance(60);
    expect(value.value).toBeCloseTo(0.5);
    clock.advance(150);
    expect(value.value).toBeCloseTo(0.5);
    clock.advance(200);
    expect(value.value).toBe(0);
    value.value = withRepeat(
      withTiming(1, { duration: 100, easing: Easing.linear }),
      2,
      true,
      done,
    );
    clock.advance(350);
    expect(value.value).toBeCloseTo(0.5);
    clock.advance(400);
    expect(value.value).toBe(0);
    expect(done).toHaveBeenCalledExactlyOnceWith(true);
    value.value = withRepeat(withTiming(1, { duration: 100, easing: Easing.linear }), -1, true);
    for (let time = 450; time <= 1450; time += 50) {
      clock.advance(time);
      expect(clock.callbacks.size).toBe(1);
    }
    expect(value.value).toBeCloseTo(0.5);
    value.cancel();
    expect(clock.callbacks.size).toBe(0);
  });
  it("keeps a delayed infinite repetition running and delivers its cancellation", () => {
    const clock = new Clock();
    const value = makeMutable(0, clock);
    const reached = vi.fn();
    const completed = vi.fn();
    value.value = withDelay(
      20,
      withRepeat(
        withTiming(1, { duration: 20, easing: Easing.linear }, reached),
        -1,
        true,
        completed,
      ),
    );
    clock.advance(30);
    expect(value.value).toBeCloseTo(0.5);
    clock.advance(40);
    expect(value.value).toBe(1);
    clock.advance(50);
    expect(value.value).toBeCloseTo(0.5);
    clock.advance(60);
    expect(value.value).toBe(0);
    expect(reached.mock.calls).toEqual([
      [true, 1],
      [true, 0],
    ]);
    expect(completed).not.toHaveBeenCalled();
    expect(clock.callbacks.size).toBe(1);
    value.cancel();
    expect(completed).toHaveBeenCalledExactlyOnceWith(false);
    expect(clock.callbacks.size).toBe(0);
  });

  it("finishes all cycles before advancing to the next step of a sequence", () => {
    const clock = new Clock();
    const value = makeMutable(0, clock);
    const completed = vi.fn();
    const final = vi.fn();
    value.value = withSequence(
      withTiming(10, { duration: 10 }),
      withRepeat(withTiming(20, { duration: 20, easing: Easing.linear }), 2, true, completed),
      withTiming(30, { duration: 20, easing: Easing.linear }, final),
    );
    clock.advance(30);
    expect(value.value).toBe(20);
    clock.advance(40);
    expect(value.value).toBe(15);
    expect(completed).not.toHaveBeenCalled();
    clock.advance(50);
    expect(value.value).toBe(10);
    expect(completed).toHaveBeenCalledExactlyOnceWith(true);
    clock.advance(60);
    expect(value.value).toBe(20);
    clock.advance(70);
    expect(final).toHaveBeenCalledExactlyOnceWith(true, 30);
    expect(clock.callbacks.size).toBe(0);
  });

  it("starts the next sequence step from the value settled by a decay", () => {
    const clock = new Clock();
    const value = makeMutable(0, clock);
    const decayed = vi.fn();
    value.value = withSequence(
      { kind: "decay", velocity: 1, deceleration: 0.9998, clamp: [0, 10], callback: decayed },
      withTiming(20, { duration: 100, easing: Easing.linear }),
    );
    clock.advance(20);
    expect(decayed).toHaveBeenCalledExactlyOnceWith(true, 10);
    expect(value.value).toBe(10);
    clock.advance(70);
    expect(value.value).toBe(15);
    clock.advance(120);
    expect(value.value).toBe(20);
    expect(clock.callbacks.size).toBe(0);
  });

  it("yields immediate repeats to one frame at a time and keeps cancellation available", () => {
    const clock = new Clock();
    const value = makeMutable(0, clock);
    const reached = vi.fn();
    const completed = vi.fn();
    value.value = withRepeat(withTiming(1, { duration: 0 }, reached), -1, false, completed);
    expect(reached).toHaveBeenCalledExactlyOnceWith(true, 1);
    expect(clock.callbacks.size).toBe(1);
    clock.advance(16);
    expect(reached.mock.calls).toEqual([
      [true, 1],
      [true, 1],
    ]);
    expect(clock.callbacks.size).toBe(1);
    value.cancel();
    expect(reached.mock.calls.at(-1)).toEqual([false, 0]);
    expect(completed).toHaveBeenCalledExactlyOnceWith(false);
    expect(clock.callbacks.size).toBe(0);
    expect(warnings.count("C06_ANIMATION_LOOP")).toBe(1);
  });

  it("finishes a finite sequence whose immediate stages exceed one frame's work budget", () => {
    const clock = new Clock();
    const value = makeMutable(0, clock);
    value.value = withSequence(
      ...Array.from({ length: 10001 }, (_, i) => withTiming(i + 1, { duration: 0 })),
    );
    expect(value.value).toBe(10000);
    expect(clock.callbacks.size).toBe(1);
    clock.advance(16);
    expect(value.value).toBe(10001);
    expect(clock.callbacks.size).toBe(0);
  });

  it("repeats a spring in reverse and finishes at the original value", () => {
    const clock = new Clock();
    const value = makeMutable(0, clock);
    const reached: unknown[] = [];
    const complete = vi.fn();
    value.value = withRepeat(
      {
        ...spring,
        stiffness: 200,
        damping: 22,
        callback: (finished, position) => {
          reached.push([finished, position]);
        },
      },
      2,
      true,
      complete,
    );
    for (let time = 16; time < 3000 && clock.callbacks.size > 0; time += 16) clock.advance(time);
    expect(reached).toEqual([
      [true, 1],
      [true, 0],
    ]);
    expect(complete).toHaveBeenCalledExactlyOnceWith(true);
    expect(value.value).toBe(0);
    expect(clock.callbacks.size).toBe(0);
  });
  it("rejects unsupported reverse composition before disturbing an active animation", () => {
    const clock = new Clock();
    const value = makeMutable(0, clock);
    value.value = withTiming(1, { duration: 50 });
    expect(() => {
      value.value = withRepeat(withSequence(withTiming(9, { duration: 10 })), 2, true);
    }).toThrow(/C06_ANIMATION_REPEAT/);
    clock.advance(50);
    expect(value.value).toBe(1);
    expect(clock.callbacks.size).toBe(0);
  });

  it("keeps the forward animation when a delayed reverse repeat wraps a sequence", () => {
    const clock = new Clock();
    const value = makeMutable(0, clock);
    value.value = withDelay(
      20,
      withRepeat(
        withSequence(
          withTiming(8, { duration: 10, easing: Easing.linear }),
          withTiming(2, { duration: 10, easing: Easing.linear }),
        ),
        2,
        true,
      ),
    );
    clock.advance(30);
    expect(value.value).toBe(8);
    clock.advance(60);
    expect(value.value).toBe(2);
    expect(clock.callbacks.size).toBe(0);
  });
  it("tells the delayed animation it was canceled while it was still waiting", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock),
      completions: unknown[] = [];
    value.value = withDelay(
      100,
      withTiming(1, { duration: 100 }, (finished, current) =>
        completions.push([finished, current]),
      ),
    );
    clock.advance(40);
    value.cancel();
    expect(completions).toEqual([[false, 0]]);
    expect(clock.callbacks.size).toBe(0);
  });
  it("interpolates between percentage translation and a unitless zero", () => {
    const clock = new Clock();
    const translation = makeMutable<number | string>("-25%", clock);
    translation.value = withTiming(0, { duration: 100, easing: Easing.linear });
    clock.advance(50);
    expect(translation.value).toBe("-12.5%");
    clock.advance(100);
    expect(translation.value).toBe(0);
    translation.value = withTiming("-25%", { duration: 100, easing: Easing.linear });
    clock.advance(150);
    expect(translation.value).toBe("-12.5%");
    clock.advance(200);
    expect(translation.value).toBe("-25%");
  });
  it("interpolates compatible dimensions and RGBA colors", () => {
    const clock = new Clock(),
      dimension = makeMutable("0%", clock),
      color = makeMutable("#00000000", clock);
    dimension.value = withTiming("100%", {
      duration: 100,
      easing: Easing.linear,
    });
    color.value = withTiming("#ffffffff", {
      duration: 100,
      easing: Easing.linear,
    });
    clock.advance(50);
    expect(dimension.value).toBe("50%");
    expect(color.value).toBe("#80808080");

    expect(Easing.bezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 6);
    dimension.cancel();
    color.cancel();
  });
});
it("uses the two real rates of an overdamped spring", () => {
  const clock = new Clock();
  const value = makeMutable(0, clock);
  value.value = { ...spring, stiffness: 100, damping: 40 };
  for (let time = 50; time <= 500; time += 50) clock.advance(time);
  const slow = -20 + Math.sqrt(300);
  const fast = -20 - Math.sqrt(300);
  const expected = 1 - (fast * Math.exp(slow * 0.5) - slow * Math.exp(fast * 0.5)) / (fast - slow);
  expect(value.value).toBeCloseTo(expected, 8);
});
