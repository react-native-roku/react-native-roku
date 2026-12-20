import { createElement, useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeMutable } from "./sharedValue";
import {
  Easing,
  cancelAnimation,
  createAnimatedComponent,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDecay,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "./reanimated";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { AnimationClock } from "./clock";
import { developmentWarnings } from "../host/degrade.fixture";

const warnings = developmentWarnings();

it("draws delayed animation targets written directly in an animated style", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  let resolved: unknown;
  function AnimatedContent() {
    resolved = useAnimatedStyle(() => ({
      width: withDelay(600, withTiming(90, { duration: 400 })),
      opacity: withTiming(0.75),
      transform: [{ translateX: withTiming(12) }],
      height: 20,
    }));
    return createElement(View, { style: resolved as { width: number; height: number } });
  }
  try {
    root.render(createElement(AnimatedContent));
    await root.whenCommitted();
    expect(resolved).toEqual({
      width: 90,
      opacity: 0.75,
      transform: [{ translateX: 12 }],
      height: 20,
    });
  } finally {
    root.unmount();
  }
});

it("lets a CSS animation adapter pass the current radius of a shared value to a native view", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  const radius = makeMutable(12);
  const AnimatedView = createAnimatedComponent(View);
  let rendered: unknown;
  function Card() {
    const style = useAnimatedStyle(() => {
      // CSS interop treats the marked value as atomic and reads its live value.
      rendered = "_isReanimatedSharedValue" in radius ? radius.value : radius;
      return { width: 100, height: 40, borderTopLeftRadius: rendered as number };
    });
    return createElement(AnimatedView, { style });
  }
  try {
    root.render(createElement(Card));
    await root.whenCommitted();
    expect(rendered).toBe(12);
  } finally {
    root.unmount();
  }
});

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
  it("finishes later Reanimated steps and reports cancellation after callback faults", async () => {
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
    cancelAnimation(value);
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
      withDecay({ velocity: 1000, clamp: [0, 10] }, decayed),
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
      withSpring(1, { stiffness: 200, damping: 22, mass: 1 }, (finished, position) => {
        reached.push([finished, position]);
      }),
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
  it("interpolates compatible dimensions and RGBA colors and preserves explicit extrapolation", () => {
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
    expect(interpolate(-1, [0, 1], [2, 4], "clamp")).toBe(2);
    expect(interpolate(2, [0, 1], [2, 4])).toBe(6);
    expect(Easing.bezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 6);
    dimension.cancel();
    color.cancel();
  });
  it("reconciles committed React props and conditional shared dependencies across effect replay", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      strictMode: true,
      viewport: { width: 800, height: 600 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
    });
    const first = makeMutable(0.25),
      second = makeMutable(0.4),
      gate = makeMutable(false);
    function Consumer({
      multiplier,
      chooseSecond = false,
    }: {
      multiplier: number;
      chooseSecond?: boolean;
    }) {
      const derived = useDerivedValue(
        () => (chooseSecond || gate.value ? second.value : first.value) * multiplier,
      );
      const style = useAnimatedStyle(() => ({ width: 100, height: 50, opacity: derived.value }));
      return createElement(View, { style });
    }
    const render = async (multiplier: number, chooseSecond = false) => {
      root.render(createElement(Consumer, { multiplier, chooseSecond }));
      await root.whenCommitted();
    };
    try {
      await render(1);
      expect(scene.root.children[0].fields.opacity).toBe(0.25);
      await render(2);
      expect(scene.root.children[0].fields.opacity).toBe(0.5);
      await render(2, true);
      expect(scene.root.children[0].fields.opacity).toBe(0.8);
      root.runSync(() => {
        first.value = 0.1;
      });
      expect(scene.root.children[0].fields.opacity).toBe(0.8);
      await render(2);
      expect(scene.root.children[0].fields.opacity).toBe(0.2);
      root.runSync(() => {
        gate.value = true;
      });
      expect(scene.root.children[0].fields.opacity).toBe(0.8);
      root.runSync(() => {
        first.value = 0.3;
        second.value = 0.2;
      });
      expect(scene.root.children[0].fields.opacity).toBe(0.4);
    } finally {
      root.unmount();
    }
    const retired = scene.operations.length;
    first.value = 0;
    second.value = 0;
    gate.value = false;
    expect(scene.operations.length).toBe(retired);
    expect(scene.nodes.size).toBe(1);
  });
  it("keeps inline timing clocks across render frames while using committed callbacks and canceling changed targets", async () => {
    vi.useFakeTimers();
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      strictMode: false,
      viewport: { width: 800, height: 600 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
    });
    const source = makeMutable(0),
      calls: Array<[string, boolean, number]> = [];
    function Consumer({ label, target = 1 }: { label: string; target?: number }) {
      const derived = useDerivedValue(() =>
        withTiming(
          source.value * target,
          {
            duration: 100,
            easing: (progress) => progress,
          },
          (finished, current) => calls.push([label, finished, Number(current)]),
        ),
      );
      const style = useAnimatedStyle(() => ({ width: 100, height: 50, opacity: derived.value }));
      return createElement(View, { style });
    }
    try {
      root.render(createElement(Consumer, { label: "old" }));
      await root.whenCommitted();
      root.runSync(() => {
        source.value = 1;
      });
      calls.length = 0;
      await vi.advanceTimersByTimeAsync(32);
      root.flush();
      await root.whenCommitted();
      expect(Number(scene.root.children[0].fields.opacity)).toBeGreaterThan(0);
      expect(Number(scene.root.children[0].fields.opacity)).toBeLessThan(1);
      root.render(createElement(Consumer, { label: "new" }));
      await root.whenCommitted();
      await vi.advanceTimersByTimeAsync(80);
      root.flush();
      await root.whenCommitted();
      expect(scene.root.children[0].fields.opacity).toBe(1);
      expect(calls).toEqual([["new", true, 1]]);
      root.render(createElement(Consumer, { label: "replacement", target: 0 }));
      await root.whenCommitted();
      await vi.advanceTimersByTimeAsync(48);
      root.flush();
      await root.whenCommitted();
      expect(Number(scene.root.children[0].fields.opacity)).toBeGreaterThan(0);
      expect(Number(scene.root.children[0].fields.opacity)).toBeLessThan(1);
    } finally {
      root.unmount();
    }
    expect(calls.at(-1)?.slice(0, 2)).toEqual(["replacement", false]);
    const retired = calls.length;
    source.value = 0;
    await vi.advanceTimersByTimeAsync(200);
    expect(calls.length).toBe(retired);
    expect(vi.getTimerCount()).toBe(0);
    expect(scene.nodes.size).toBe(1);
  });
  it("drives committed native styles through shared React hooks and stops all owned work on unmount", async () => {
    vi.useFakeTimers();
    const scene = new RecordingSceneGraph(),
      AnimatedView = createAnimatedComponent(View);
    const root = createNativeRoot(scene, {
      viewport: { width: 800, height: 600 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: () => 10 }),
      },
    });
    let presence: ReturnType<typeof makeMutable<number>>;
    function Consumer() {
      const source = useSharedValue(0);
      presence = source;
      const opacity = useDerivedValue(() =>
        withTiming(source.value, { duration: 100, easing: Easing.linear }),
      );
      const style = useAnimatedStyle(() => ({
        width: 100,
        height: 50,
        opacity: opacity.value,
      }));
      useEffect(() => {
        source.value = 1;
      }, [source]);
      return createElement(AnimatedView, { style });
    }
    root.render(createElement(Consumer));
    await root.whenCommitted();
    expect(scene.root.children[0].fields.opacity).toBe(0);
    await vi.advanceTimersByTimeAsync(48);
    root.flush();
    await root.whenCommitted();
    expect(Number(scene.root.children[0].fields.opacity)).toBeGreaterThan(0);
    expect(Number(scene.root.children[0].fields.opacity)).toBeLessThan(1);
    await vi.advanceTimersByTimeAsync(64);
    root.flush();
    await root.whenCommitted();
    expect(scene.root.children[0].fields.opacity).toBe(1);
    root.runSync(() => {
      presence!.value = 0;
    });
    await vi.advanceTimersByTimeAsync(16);
    root.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(scene.nodes.size).toBe(1);
  });
});

it("uses the two real rates of an overdamped spring", () => {
  const clock = new Clock();
  const value = makeMutable(0, clock);
  value.value = withSpring(1, { mass: 1, stiffness: 100, damping: 40 });
  for (let time = 50; time <= 500; time += 50) clock.advance(time);
  const slow = -20 + Math.sqrt(300);
  const fast = -20 - Math.sqrt(300);
  const expected = 1 - (fast * Math.exp(slow * 0.5) - slow * Math.exp(fast * 0.5)) / (fast - slow);
  expect(value.value).toBeCloseTo(expected, 8);
});
