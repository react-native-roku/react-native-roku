import { createElement, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { State } from "../react-native/gestureHandler";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { View } from "../react-native/primitives";
import type { ScrollViewHandle } from "../react-native/scrollView";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { AnimationClock } from "./clock";
import Animated, { type AnimatedRef } from "./reanimated";
import {
  Extrapolate,
  Extrapolation,
  ReduceMotion,
  FadeIn,
  FadeInDown,
  FadeOut,
  Keyframe,
  Layout,
  LinearTransition,
  SlideInLeft,
  ZoomOut,
  clamp,
  createAnimatedComponent,
  interpolate,
  interpolateColor,
  isConfigured,
  isReanimated3,
  makeMutable,
  runOnJS,
  runOnUI,
  scrollTo,
  useAnimatedGestureHandler,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedRef,
  useDerivedValue,
  useEvent,
  useReducedMotion,
  useScrollOffset,
  useScrollViewOffset,
  useSharedValue,
  withDecay,
  withSpring,
  withTiming,
} from "./reanimated";
import {
  createSynchronizable,
  createWorkletRuntime,
  runOnRuntimeAsync,
  runOnUIAsync,
  scheduleOnRN,
  scheduleOnUI,
} from "./worklets";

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
  run(to: number, step = 16) {
    for (let at = this.time + step; at <= to; at += step) this.advance(at);
  }
}
const warnings = developmentWarnings();
const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) };

it("reports the modern Reanimated implementation through the legacy configuration probe", () => {
  expect(isConfigured()).toBe(true);
  expect(isConfigured()).toBe(isReanimated3());
});

describe("withSpring", () => {
  it("settles on the target, reports once and keeps the configured physics", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock),
      done: unknown[] = [];
    value.value = withSpring(100, {}, (finished, current) => done.push([finished, current]));
    clock.run(100);
    expect(value.value).toBeGreaterThan(0);
    expect(value.value).toBeLessThan(100);
    clock.run(3000);
    expect(value.value).toBe(100);
    expect(done).toEqual([[true, 100]]);
  });
  it("with a duration and a low damping ratio overshoots, and clamps when asked", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock);
    let peak = 0;
    value.addListener(1, (next) => (peak = Math.max(peak, next)));
    value.value = withSpring(100, { duration: 600, dampingRatio: 0.3 });
    clock.run(2000);
    expect(peak).toBeGreaterThan(100);
    const clamped = makeMutable(0, clock);
    let clampedPeak = 0;
    clamped.addListener(1, (next) => (clampedPeak = Math.max(clampedPeak, next)));
    clamped.value = withSpring(100, { duration: 600, dampingRatio: 0.3, overshootClamping: true });
    clock.run(4000);
    expect(clampedPeak).toBe(100);
  });
  it("mass, stiffness and damping apply directly, and a spring with no time jumps to the target", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock);
    value.value = withSpring(10, { mass: 1, stiffness: 100, damping: 10 });
    clock.run(4000);
    expect(value.value).toBe(10);
    value.value = withSpring(20, { duration: 0, dampingRatio: 1 });
    clock.run(4100);
    expect(value.value).toBe(20);
  });
});

describe("withDecay", () => {
  it("moves in the direction of the velocity, slows down and stops", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock),
      done: unknown[] = [];
    value.value = withDecay({ velocity: 1000 }, (finished, current) =>
      done.push([finished, current]),
    );
    clock.run(100);
    const early = value.value as number;
    expect(early).toBeGreaterThan(50);
    clock.run(200);
    const speedEarly = early / 100,
      speedLater = ((value.value as number) - early) / 100;
    expect(speedLater).toBeLessThan(speedEarly);
    clock.run(60000);
    expect(done).toHaveLength(1);
    expect((done[0] as unknown[])[0]).toBe(true);
    // Reanimated's rate: total distance is velocity * factor / 1000 / ((1 - deceleration) * 0.1).
    expect(value.value).toBeGreaterThan(4900);
    expect(value.value).toBeLessThan(5001);
  });
  it("stops at the clamp bound in either direction", () => {
    const clock = new Clock(),
      up = makeMutable(10, clock),
      down = makeMutable(10, clock);
    up.value = withDecay({ velocity: 5000, clamp: [0, 100] });
    down.value = withDecay({ velocity: -5000, clamp: [0, 100] });
    clock.run(5000);
    expect(up.value).toBe(100);
    expect(down.value).toBe(0);
  });
  it("a cancelled decay reports false, and bad configuration is rejected", () => {
    const clock = new Clock(),
      value = makeMutable(0, clock),
      done: boolean[] = [];
    value.value = withDecay({ velocity: 100 }, (finished) => done.push(finished));
    clock.run(32);
    value.value = withTiming(0, { duration: 0 });
    expect(done).toEqual([false]);
    expect(() => withDecay({ velocity: Number.NaN })).toThrow(/C06_ANIMATION_VALUE/);
    expect(() => withDecay({ clamp: [5, 1] })).toThrow(/C06_ANIMATION_VALUE/);
  });
  it("says once that a rubber band is not drawn", () => {
    withDecay({ velocity: 1, clamp: [0, 1], rubberBandEffect: true });
    withDecay({ velocity: 1, clamp: [0, 1], rubberBandEffect: true });
    expect(warnings.count("C06_ANIMATION_VALUE")).toBe(1);
  });
});

describe("hooks and helpers libraries import", () => {
  async function mount(element: unknown) {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        strictMode: false,
        viewport: { width: 800, height: 600 },
        text,
      });
    root.render(element as never);
    await root.whenCommitted();
    return { scene, root };
  }
  it("observes native scroll offsets and reattaches the legacy hook to a replacement ref", async () => {
    expect(useScrollViewOffset).toBeTypeOf("function");
    expect(useScrollViewOffset).toBe(useScrollOffset);
    const offset = makeMutable(-1);
    const contentSize = vi.fn();
    const scrollEvents = vi.fn();
    let ref: AnimatedRef<ScrollViewHandle> | undefined;
    function App({ horizontal }: { horizontal: boolean }) {
      const scrollRef = useAnimatedRef<ScrollViewHandle>();
      ref = scrollRef;
      const observed = useScrollViewOffset(scrollRef, offset);
      expect(observed).toBe(offset);
      return createElement(
        View,
        null,
        createElement(
          Animated.ScrollView,
          {
            key: String(horizontal),
            ref: scrollRef,
            horizontal,
            style: { width: 100, height: 100 },
            showsHorizontalScrollIndicator: false,
            showsVerticalScrollIndicator: false,
            onContentSizeChange: contentSize,
            onScroll: scrollEvents,
          },
          createElement(View, {
            style: horizontal ? { width: 300, height: 100 } : { width: 100, height: 300 },
          }),
        ),
      );
    }
    const { root } = await mount(createElement(App, { horizontal: false }));
    root.flush();
    await root.whenCommitted();
    expect(contentSize).toHaveBeenLastCalledWith(100, 300);
    expect(offset.value).toBe(0);
    expect(ref?.current?.scrollTo).toBeTypeOf("function");
    ref!.current!.scrollTo({ y: 40, animated: false });
    await root.whenCommitted();
    root.flush();
    await root.whenCommitted();
    expect(scrollEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({
        nativeEvent: expect.objectContaining({ contentOffset: { x: 0, y: 40 } }),
      }),
    );
    expect(offset.value).toBe(40);
    root.render(createElement(App, { horizontal: true }));
    await root.whenCommitted();
    root.flush();
    await root.whenCommitted();
    expect(contentSize).toHaveBeenLastCalledWith(300, 100);
    expect(offset.value).toBe(0);
    scrollTo(ref!, 27, 0, false);
    await root.whenCommitted();
    expect(offset.value).toBe(27);
    root.unmount();
  });
  it("useAnimatedReaction runs on mount with null, then when the prepared result changes", async () => {
    const source = makeMutable(1),
      other = makeMutable(0),
      seen: Array<[number, number | null]> = [];
    function Consumer() {
      useAnimatedReaction(
        () => Math.floor(source.value / 10),
        (current, previous) => seen.push([current, previous]),
      );
      return createElement(View, null);
    }
    const { root } = await mount(createElement(Consumer));
    expect(seen).toEqual([[0, null]]);
    root.runSync(() => {
      source.value = 5;
    });
    expect(seen).toEqual([[0, null]]);
    root.runSync(() => {
      source.value = 25;
      other.value = 1;
    });
    expect(seen).toEqual([
      [0, null],
      [2, 0],
    ]);
    root.unmount();
    source.value = 99;
    expect(seen).toHaveLength(2);
  });
  it("a derived value that builds a fresh object each render does not loop a reaction that sets state", async () => {
    // What react-native-reanimated-carousel does: a derived `{ negativeRange, positiveRange }`
    // that a reaction copies into state. React error 185 came from every render publishing a
    // new object that set state again.
    const offset = makeMutable(0);
    let renders = 0;
    function Consumer() {
      renders++;
      const ranges = useDerivedValue(() => ({
        negativeRange: [0, 0],
        positiveRange: [Math.floor(offset.value / 10), Math.floor(offset.value / 10) + 2],
      }));
      const [shown, setShown] = useState(ranges.value);
      useAnimatedReaction(
        () => ranges.value,
        (value) => scheduleOnRN(setShown, value),
      );
      return createElement(View, { nativeID: `range-${shown.positiveRange[0]}` });
    }
    const { scene, root } = await mount(createElement(Consumer));
    expect(renders).toBeLessThan(6);
    const ids = () => [...scene.nodes.values()].map((node) => node.fields.id);
    expect(ids()).toContain("range-0");
    root.runSync(() => {
      offset.value = 30;
    });
    // The RN queue runs after the shared-value publication and before the React commit.
    expect(ids()).toContain("range-0");
    await vi.waitFor(() => expect(ids()).toContain("range-3"));
    expect(renders).toBeLessThan(12);
  });
  it("useAnimatedReaction follows a shared value that an animation drives", async () => {
    vi.useFakeTimers();
    try {
      const value = makeMutable(0),
        seen: number[] = [];
      function Consumer() {
        useAnimatedReaction(
          () => value.value,
          (current) => seen.push(current),
        );
        return createElement(View, null);
      }
      const { root } = await mount(createElement(Consumer));
      value.value = withTiming(1, { duration: 100, easing: (progress) => progress });
      await vi.advanceTimersByTimeAsync(200);
      expect(seen[0]).toBe(0);
      expect(seen[seen.length - 1]).toBe(1);
      expect(seen.length).toBeGreaterThan(3);
      root.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
  it("animatedProps reach the component and entering and exiting props are dropped", async () => {
    const AnimatedView = createAnimatedComponent(View);
    function Consumer() {
      const progress = useSharedValue(0.5);
      const animatedProps = useAnimatedProps(() => ({
        style: { width: 10, height: 10, opacity: progress.value },
      }));
      return createElement(AnimatedView, {
        animatedProps,
        entering: {},
        exiting: {},
        layout: {},
      } as never);
    }
    const { scene, root } = await mount(createElement(Consumer));
    expect(scene.root.children[0].fields.opacity).toBe(0.5);
    root.unmount();
  });
  it("useAnimatedScrollHandler gives an onScroll that receives the event and the drag phases", () => {
    const calls: string[] = [];
    let handler: ((event: unknown) => void) | undefined;
    function Consumer() {
      handler = useAnimatedScrollHandler({
        onScroll: (event) => calls.push(`scroll ${event.contentOffset.y}`),
        onBeginDrag: () => calls.push("begin"),
        onMomentumEnd: () => calls.push("end"),
      });
      return createElement(View, null);
    }
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        strictMode: false,
        viewport: { width: 800, height: 600 },
        text,
      });
    root.render(createElement(Consumer) as never);
    root.flush();
    handler!({ nativeEvent: { contentOffset: { x: 0, y: 7 } } });
    const phases = (handler as unknown as Record<symbol, Record<string, (e: unknown) => void>>)[
      Object.getOwnPropertySymbols(handler!)[0]
    ];
    phases.onScrollBeginDrag({});
    phases.onMomentumScrollEnd({});
    phases.onScrollEndDrag({});
    expect(calls).toEqual(["scroll 7", "begin", "end"]);
    root.unmount();
  });
  it("Extrapolation values drive interpolate, and clamp and interpolateColor work", () => {
    expect(Extrapolation).toEqual({ IDENTITY: "identity", CLAMP: "clamp", EXTEND: "extend" });
    expect(Extrapolate).toBe(Extrapolation);
    expect(interpolate(2, [0, 1], [0, 10], Extrapolation.CLAMP)).toBe(10);
    expect(interpolate(2, [0, 1], [0, 10], Extrapolation.EXTEND)).toBe(20);
    expect(interpolate(2, [0, 1], [0, 10], Extrapolation.IDENTITY)).toBe(2);
    expect(clamp(5, 0, 3)).toBe(3);
    expect(interpolateColor(0.5, [0, 1], ["#000000", "#ffffff"])).toBe("rgba(128, 128, 128, 1)");
    expect(interpolateColor(5, [0, 1], ["#ff0000", "#0000ff"])).toBe("rgba(0, 0, 255, 1)");
    expect(interpolateColor(0, [0, 1], ["rgba(255, 0, 0, 0)", "red"])).toBe("rgba(255, 0, 0, 0)");
    expect(ReduceMotion.System).toBe("system");
    expect(useReducedMotion()).toBe(false);
  });
  it("scrollTo calls the view's scrollTo, and says once when there is none", () => {
    const scrollToView = vi.fn();
    scrollTo({ current: { scrollTo: scrollToView } }, 1, 2, true);
    expect(scrollToView).toHaveBeenCalledWith({ x: 1, y: 2, animated: true });
    scrollTo({ current: null }, 0, 0, false);
    scrollTo(() => ({}), 0, 0, false);
    expect(warnings.count("C06_COMMAND")).toBe(1);
  });
});

describe("layout animation builders and the default export", () => {
  it("builders chain and build, so entering={FadeIn.duration(300).delay(50)} works, and say so once", () => {
    expect(FadeIn.duration(300).delay(50).springify().damping(10).build()()).toEqual({});
    expect(SlideInLeft.withCallback(() => {}).reduceMotion("never")).toBeDefined();
    expect(new ZoomOut().duration(1)).toBeInstanceOf(ZoomOut);
    expect(LinearTransition.springify().build()).toBeTypeOf("function");
    expect(Layout.presetName).toBe("Layout");
    expect(
      new Keyframe({ 0: { opacity: 0 }, 100: { opacity: 1 } }).duration(300).build()(),
    ).toEqual({});
    expect(warnings.count("C06_LAYOUT_ANIMATION")).toBe(1);
  });
  it("an animated view with entering, exiting and layout drops them and still draws", async () => {
    const Animated = (await import("./reanimated")).default;
    const element = createElement(Animated.View, {
      entering: FadeInDown.duration(200),
      exiting: FadeOut,
      layout: LinearTransition,
      nativeID: "boxed",
    });
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        strictMode: false,
        viewport: { width: 800, height: 600 },
        text,
      });
    root.render(element as never);
    await root.whenCommitted();
    expect([...scene.nodes.values()].some((node) => node.fields.id === "boxed")).toBe(true);
    expect(warnings.count("C06_LAYOUT_ANIMATION")).toBe(1);
  });
  it("completes an entering keyframe once when its animated view mounts", async () => {
    const scene = new RecordingSceneGraph();
    const completed = vi.fn();
    const entering = new Keyframe({ 0: { opacity: 0 }, 100: { opacity: 1 } }).withCallback(
      completed,
    );
    const root = createNativeRoot(scene, { viewport: { width: 800, height: 600 }, text });
    expect(completed).not.toHaveBeenCalled();
    root.render(createElement(Animated.View, { entering, nativeID: "splash" }) as never);
    await root.whenCommitted();
    expect(completed).toHaveBeenCalledExactlyOnceWith(true);
    root.render(createElement(Animated.View, { entering, nativeID: "updated" }) as never);
    await root.whenCommitted();
    expect(completed).toHaveBeenCalledExactlyOnceWith(true);
    root.unmount();
  });
  it("useEvent's handler carries the worklet handler that react-native-keyboard-controller registers with a view", async () => {
    let handler: ReturnType<typeof useEvent<{ height: number }>> | undefined;
    const seen: number[] = [];
    function Consumer() {
      handler = useEvent<{ height: number }>(
        (event) => seen.push(event.height),
        ["onKeyboardMove"],
      );
      return createElement(View, null);
    }
    const root = createNativeRoot(new RecordingSceneGraph(), {
      strictMode: false,
      viewport: { width: 800, height: 600 },
      text,
    });
    root.render(createElement(Consumer) as never);
    await root.whenCommitted();
    expect("workletEventHandler" in handler!).toBe(true);
    expect(() => handler!.workletEventHandler.registerForEvents(7)).not.toThrow();
    expect(() => handler!.current.unregisterFromEvents()).not.toThrow();
    handler!({ nativeEvent: { height: 3 } });
    handler!({ height: 4 });
    expect(seen).toEqual([3, 4]);
  });
  it("the default export takes the prop whitelists @gorhom/bottom-sheet registers at import", async () => {
    const Animated = (await import("./reanimated")).default;
    expect(() => Animated.addWhitelistedUIProps({ decelerationRate: true })).not.toThrow();
    expect(() => Animated.addWhitelistedNativeProps({ text: true })).not.toThrow();
  });
});

describe("running work on the UI runtime", () => {
  it("runOnUI and scheduleOnUI run the work after the current turn, in order, with the arguments", async () => {
    const log: string[] = [];
    runOnUI((a: string, b: string) => log.push(a + b))("x", "y");
    scheduleOnUI((value: string) => log.push(value), "z");
    log.push("sync");
    expect(log).toEqual(["sync"]);
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(["sync", "xy", "z"]);
  });
  it("queues RN callbacks in order including calls from an RN callback", async () => {
    const seen: number[] = [];
    scheduleOnRN((value: number) => seen.push(value), 4);
    const enqueue = runOnJS((value: number) => {
      seen.push(value);
      scheduleOnRN(() => seen.push(7));
      return 42;
    });
    expect(enqueue(5)).toBeUndefined();
    scheduleOnRN(() => seen.push(6));
    expect(seen).toEqual([]);
    await Promise.resolve();
    expect(seen).toEqual([4, 5, 6]);
    await Promise.resolve();
    expect(seen).toEqual([4, 5, 6, 7]);
  });
  it("runOnUIAsync resolves with the result", async () => {
    await expect(runOnUIAsync((a: number, b: number) => a + b, 1, 2)).resolves.toBe(3);
    await expect(
      runOnUIAsync(() => {
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
  });
  it("createWorkletRuntime takes a name or a config and runs the initializer once", async () => {
    const init = vi.fn(),
      named = createWorkletRuntime("physics", init);
    expect(named.name).toBe("physics");
    expect(init).not.toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();
    expect(init).toHaveBeenCalledTimes(1);
    const configured = createWorkletRuntime({ name: "audio" });
    expect(configured.name).toBe("audio");
    expect(configured.id).not.toBe(named.id);
    await expect(runOnRuntimeAsync(named, (value: number) => value * 2, 21)).resolves.toBe(42);
  });
  it("a synchronizable holds one value", () => {
    const counter = createSynchronizable(1);
    counter.setBlocking((value) => value + 1);
    expect(counter.getBlocking()).toBe(2);
    expect(counter.getDirty()).toBe(2);
  });
});

it("contains fire-and-forget worklet failures while preserving call order", async () => {
  const next = vi.fn();
  const fail = () => {
    throw Error("scheduled function failed");
  };
  const reject = async () => {
    throw Error("scheduled function rejected");
  };
  expect(() => scheduleOnRN(fail)).not.toThrow();
  scheduleOnRN(reject);
  scheduleOnUI(fail);
  scheduleOnUI(reject);
  scheduleOnUI(next, "first");
  scheduleOnUI(next, "second");
  expect(next).not.toHaveBeenCalled();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(next.mock.calls).toEqual([["first"], ["second"]]);
  expect(warnings.count("C32_WORKLET_TASK")).toBe(1);
  await expect(runOnUIAsync(reject)).rejects.toThrow("scheduled function rejected");
});

it("keeps legacy gesture callbacks and their shared context across a render", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 800, height: 600 }, text });
  const events: unknown[] = [];
  type Pan = { state: number; oldState: number; translationX: number };
  let handler: ((event: Pan | { nativeEvent: Pan }) => void) | undefined;
  function App({ label }: { label: string }) {
    handler = useAnimatedGestureHandler<Pan, { origin?: number }>({
      onStart: (event, context) => {
        context.origin = event.translationX;
      },
      onActive: (event, context) =>
        events.push([label, "active", event.translationX, context.origin]),
      onEnd: (_event, context) => events.push([label, "end", context.origin]),
      onCancel: () => events.push(["cancel"]),
      onFail: () => events.push(["fail"]),
      onFinish: (_event, _context, interrupted) => events.push(["finish", interrupted]),
    });
    return createElement(View);
  }
  try {
    root.render(createElement(App, { label: "initial" }));
    await root.whenCommitted();
    const emit = handler!;
    emit({ nativeEvent: { oldState: 0, state: State.BEGAN, translationX: 3 } });
    root.render(createElement(App, { label: "updated" }));
    await root.whenCommitted();
    expect(handler).toBe(emit);
    emit({ oldState: State.BEGAN, state: State.ACTIVE, translationX: 14 });
    emit({ oldState: State.ACTIVE, state: State.END, translationX: 17 });
    emit({ oldState: State.BEGAN, state: State.FAILED, translationX: 0 });
    emit({ oldState: State.ACTIVE, state: State.CANCELLED, translationX: 0 });
    expect(events).toEqual([
      ["updated", "active", 14, 3],
      ["updated", "end", 3],
      ["finish", false],
      ["fail"],
      ["finish", true],
      ["cancel"],
      ["finish", true],
    ]);
  } finally {
    root.unmount();
  }
});
