import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Animated, Easing, Value, ValueXY } from "./legacyAnimated";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const frames = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const linear = { easing: Easing.linear };

describe("Animated.timing defaults", () => {
  it("lasts 500 ms with the ease-in-out curve unless told otherwise", async () => {
    const value = new Value(0),
      done = vi.fn();
    Animated.timing(value, { toValue: 100 }).start(done);
    await frames(240);
    expect(value.__getValue()).toBeCloseTo(100 * Easing.inOut(Easing.ease)(240 / 500), 6);
    await frames(240);
    expect(done).not.toHaveBeenCalled();
    await frames(32);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(value.__getValue()).toBe(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("holds the value for `delay` before it starts, and a stop during the wait is unfinished", async () => {
    const value = new Value(0),
      done = vi.fn();
    Animated.timing(value, { toValue: 100, duration: 100, delay: 100, ...linear }).start(done);
    await frames(96);
    expect(value.__getValue()).toBe(0);
    await frames(48);
    expect(value.__getValue()).toBeCloseTo(44);
    await frames(100);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    const stopped = vi.fn(),
      waiting = Animated.timing(value, { toValue: 0, delay: 100 });
    waiting.start(stopped);
    await frames(48);
    waiting.stop();
    expect(stopped).toHaveBeenCalledExactlyOnceWith({ finished: false });
    expect(value.__getValue()).toBe(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("calls onComplete and resets to the value the Value was created with", async () => {
    const value = new Value(7),
      onComplete = vi.fn(),
      animation = Animated.timing(value, { toValue: 9, duration: 32, onComplete, ...linear });
    animation.start();
    await frames(64);
    expect(onComplete).toHaveBeenCalledExactlyOnceWith({ finished: true });
    animation.reset();
    expect(value.__getValue()).toBe(7);
  });
});

describe("Animated.delay and Animated.stagger", () => {
  it("delay finishes after the wait", async () => {
    const done = vi.fn();
    Animated.delay(100).start(done);
    await frames(96);
    expect(done).not.toHaveBeenCalled();
    await frames(32);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    const now = vi.fn();
    Animated.delay(0).start(now);
    expect(now).toHaveBeenCalledExactlyOnceWith({ finished: true });
  });

  it("delay can run inside a sequence and be stopped", async () => {
    const value = new Value(0),
      done = vi.fn(),
      sequence = Animated.sequence([
        Animated.delay(100),
        Animated.timing(value, { toValue: 1, duration: 32, ...linear }),
      ]);
    sequence.start(done);
    await frames(96);
    expect(value.__getValue()).toBe(0);
    await frames(100);
    expect(value.__getValue()).toBe(1);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    const stopped = vi.fn();
    sequence.reset();
    sequence.start(stopped);
    await frames(32);
    sequence.stop();
    expect(stopped).toHaveBeenCalledExactlyOnceWith({ finished: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stagger starts each animation `time` after the one before it", async () => {
    const values = [new Value(0), new Value(0), new Value(0)],
      done = vi.fn();
    Animated.stagger(
      50,
      values.map((value) => Animated.timing(value, { toValue: 100, duration: 100, ...linear })),
    ).start(done);
    await frames(48);
    expect(values.map((value) => value.__getValue())).toEqual([48, 0, 0]);
    await frames(48);
    expect(values.map((value) => value.__getValue())).toEqual([96, 32, 0]);
    await frames(32);
    // Each delay ends on the first frame at or after its time.
    expect(values[2].__getValue()).toBe(16);
    expect(done).not.toHaveBeenCalled();
    await frames(100);
    expect(values.map((value) => value.__getValue())).toEqual([100, 100, 100]);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stopping a stagger stops every animation and reports it once", async () => {
    const values = [new Value(0), new Value(0)],
      done = vi.fn(),
      stagger = Animated.stagger(
        50,
        values.map((value) => Animated.timing(value, { toValue: 100, duration: 200 })),
      );
    stagger.start(done);
    await frames(64);
    stagger.stop();
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: false });
    const stopped = values.map((value) => value.__getValue());
    await frames(400);
    expect(values.map((value) => value.__getValue())).toEqual(stopped);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("Animated.parallel and Animated.sequence", () => {
  it("parallel waits for every animation and stops the rest when one is interrupted", async () => {
    const a = new Value(0),
      b = new Value(0),
      done = vi.fn(),
      both = Animated.parallel([
        Animated.timing(a, { toValue: 1, duration: 32, ...linear }),
        Animated.timing(b, { toValue: 1, duration: 96, ...linear }),
      ]);
    both.start(done);
    await frames(48);
    expect(done).not.toHaveBeenCalled();
    await frames(64);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    const failed = vi.fn(),
      interrupted = Animated.parallel([
        Animated.timing(a, { toValue: 0, duration: 200 }),
        Animated.timing(b, { toValue: 0, duration: 200 }),
      ]);
    interrupted.start(failed);
    await frames(32);
    a.setValue(5);
    expect(failed).toHaveBeenCalledExactlyOnceWith({ finished: false });
    const frozen = b.__getValue();
    await frames(300);
    expect(b.__getValue()).toBe(frozen);
  });

  it("parallel with stopTogether false lets the others finish", async () => {
    const a = new Value(0),
      b = new Value(0),
      done = vi.fn();
    Animated.parallel(
      [
        Animated.timing(a, { toValue: 1, duration: 200, ...linear }),
        Animated.timing(b, { toValue: 1, duration: 100, ...linear }),
      ],
      { stopTogether: false },
    ).start(done);
    await frames(32);
    a.setValue(0.5);
    await frames(200);
    expect(b.__getValue()).toBe(1);
    expect(done).toHaveBeenCalledOnce();
  });

  it("an empty sequence or parallel finishes immediately", () => {
    const sequence = vi.fn(),
      parallel = vi.fn();
    Animated.sequence([]).start(sequence);
    Animated.parallel([]).start(parallel);
    expect(sequence).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(parallel).toHaveBeenCalledExactlyOnceWith({ finished: true });
  });
});

describe("Animated.loop", () => {
  it("yields synchronous iterations and retires queued work when the loop stops", async () => {
    const value = new Value(0);
    const iteration = vi.fn();
    const ended = vi.fn();
    const loop = Animated.loop(
      Animated.timing(value, { toValue: 1, duration: 0, onComplete: iteration }),
      { iterations: 10_000 },
    );
    loop.start(ended);
    expect(iteration).toHaveBeenCalledTimes(1);
    await frames(32);
    expect(iteration).toHaveBeenCalledTimes(3);
    expect(ended).not.toHaveBeenCalled();
    loop.stop();
    await frames(100);
    expect(iteration).toHaveBeenCalledTimes(3);
    expect(ended).toHaveBeenCalledExactlyOnceWith({ finished: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("completes a finite immediate loop once and drops queued work on reset", async () => {
    const value = new Value(0);
    const iteration = vi.fn();
    const completed = vi.fn();
    const loop = Animated.loop(
      Animated.timing(value, { toValue: 1, duration: 0, onComplete: iteration }),
      { iterations: 3 },
    );
    loop.start();
    loop.reset();
    await frames(64);
    expect(iteration).toHaveBeenCalledTimes(1);
    loop.start(completed);
    await frames(32);
    expect(iteration).toHaveBeenCalledTimes(4);
    expect(completed).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("runs the animation `iterations` times and then reports finished", async () => {
    const value = new Value(0),
      starts = vi.fn(),
      done = vi.fn();
    Animated.loop(
      Animated.timing(value, { toValue: 1, duration: 48, onComplete: starts, ...linear }),
      { iterations: 3 },
    ).start(done);
    await frames(48 * 3 - 16);
    expect(starts).toHaveBeenCalledTimes(2);
    expect(done).not.toHaveBeenCalled();
    await frames(200);
    expect(starts).toHaveBeenCalledTimes(3);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
    expect(value.__getValue()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resets the value before each iteration unless resetBeforeIteration is false", async () => {
    const run = async (resetBeforeIteration: boolean) => {
      const value = new Value(0),
        seen: number[] = [];
      value.addListener(({ value: next }) => seen.push(next));
      Animated.loop(Animated.timing(value, { toValue: 1, duration: 48, ...linear }), {
        iterations: 3,
        resetBeforeIteration,
      }).start();
      await frames(400);
      return seen;
    };
    const reset = await run(true),
      kept = await run(false);
    expect(reset.some((next, index) => index > 0 && next < reset[index - 1])).toBe(true);
    expect(kept.every((next, index) => index === 0 || next >= kept[index - 1])).toBe(true);
    expect(kept.at(-1)).toBe(1);
  });

  it("loops a sequence forever by default until it is stopped", async () => {
    const value = new Value(0),
      round = vi.fn(),
      done = vi.fn(),
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(value, { toValue: 1, duration: 32, ...linear }),
          Animated.timing(value, { toValue: 0, duration: 32, onComplete: round, ...linear }),
        ]),
      );
    loop.start(done);
    await frames(64 * 10 + 8);
    expect(round).toHaveBeenCalledTimes(10);
    expect(done).not.toHaveBeenCalled();
    loop.stop();
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: false });
    expect(vi.getTimerCount()).toBe(0);
    await frames(500);
    expect(round).toHaveBeenCalledTimes(10);
  });

  it("finishes at once for zero iterations and stops when an iteration is interrupted", async () => {
    const value = new Value(0),
      none = vi.fn();
    Animated.loop(Animated.timing(value, { toValue: 1 }), { iterations: 0 }).start(none);
    expect(none).toHaveBeenCalledExactlyOnceWith({ finished: true });
    const done = vi.fn();
    Animated.loop(Animated.timing(value, { toValue: 1, duration: 100 })).start(done);
    await frames(32);
    value.setValue(0.3);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("loops springs and a delay between pulses", async () => {
    const value = new Value(0),
      rounds = vi.fn(),
      loop = Animated.loop(
        Animated.sequence([
          Animated.spring(value, { toValue: 1, onComplete: rounds }),
          Animated.delay(50),
          Animated.timing(value, { toValue: 0, duration: 32 }),
        ]),
        { iterations: 2 },
      ),
      done = vi.fn();
    loop.start(done);
    await frames(20_000);
    expect(rounds).toHaveBeenCalledTimes(2);
    expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
  });
});

describe("animated styles from new values", () => {
  it("renders a ValueXY translate transform and a spring-driven scale", async () => {
    const scene = new RecordingSceneGraph(),
      xy = new ValueXY({ x: 0, y: 0 }),
      scale = new Value(1),
      root = createNativeRoot(scene, {
        viewport: { width: 800, height: 600 },
        text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
      });
    root.render(
      createElement(Animated.View, {
        style: { width: 100, height: 50, transform: [...xy.getTranslateTransform(), { scale }] },
      }),
    );
    await root.whenCommitted();
    Animated.spring(scale, { toValue: 2, overshootClamping: true }).start();
    Animated.timing(xy, { toValue: { x: 40, y: 10 }, duration: 64, ...linear }).start();
    await frames(8000);
    root.flush();
    await root.whenCommitted();
    const fields = scene.root.children[0].fields;
    expect((fields.translation as number[])[0]).toBeCloseTo(40);
    expect(fields.scale).toEqual([2, 2]);
    root.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
