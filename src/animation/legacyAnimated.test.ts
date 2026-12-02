import { createElement, useEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Animated, Easing } from "./legacyAnimated";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { developmentWarnings } from "../host/degrade.fixture";
const warnings = developmentWarnings();
afterEach(() => vi.useRealTimers());

it("keeps later animations and composed completions live through callback faults", async () => {
  vi.useFakeTimers();
  const value = new Animated.Value(0);
  const calls: string[] = [];
  const next = vi.fn();
  Animated.sequence([
    Animated.timing(value, {
      toValue: 1,
      duration: 16,
      onComplete: () => {
        calls.push("first");
        throw new Error("animation completion threw");
      },
    }),
    Animated.timing(value, { toValue: 2, duration: 16, onComplete: next }),
  ]).start(async ({ finished }) => {
    calls.push("sequence " + finished);
    throw new Error("sequence observer rejected");
  });
  Animated.parallel([]).start(() => {
    calls.push("empty");
    throw new Error("empty observer threw");
  });
  await vi.advanceTimersByTimeAsync(64);
  expect(calls).toEqual(["empty", "first", "sequence true"]);
  expect(next).toHaveBeenCalledExactlyOnceWith({ finished: true });
  expect(value.__getValue()).toBe(2);
  expect(warnings.count("C06_ANIMATED_CALLBACK")).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("preserves stopped-value delivery and resets through callback faults", async () => {
  const failure = new Error("stopped-value callback failed");
  const value = new Animated.Value(1);
  const vector = new Animated.ValueXY({ x: 1, y: 2 });
  const color = new Animated.Color("#ff0000");
  value.setValue(5);
  vector.setValue({ x: 3, y: 4 });
  color.setValue("#00ff00");
  const stopped = vi.fn().mockRejectedValue(failure);
  value.stopAnimation(stopped);
  expect(stopped).toHaveBeenCalledExactlyOnceWith(5);
  const beforeReset: number[] = [];
  value.resetAnimation((previous) => {
    beforeReset.push(previous);
    throw failure;
  });
  vector.resetAnimation(() => Promise.reject(failure));
  color.resetAnimation(() => {
    throw failure;
  });
  await Promise.resolve();
  expect(beforeReset).toEqual([5]);
  expect(value.__getValue()).toBe(1);
  expect(vector.__getValue()).toEqual({ x: 1, y: 2 });
  expect(color.__getValue()).toBe("rgba(255, 0, 0, 1)");
  expect(warnings.count("C06_ANIMATED_CALLBACK")).toBe(1);
});

it("commits legacy animated arithmetic and cancels completion on owner retirement", async () => {
  vi.useFakeTimers();
  const scene = new RecordingSceneGraph(),
    value = new Animated.Value(0),
    completed = vi.fn();
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: () => 10 }),
    },
  });
  function Owner() {
    useEffect(() => {
      const animation = Animated.timing(value, {
        toValue: 100,
        duration: 100,
        easing: Easing.linear,
      });
      animation.start(completed);
      return () => animation.stop();
    }, []);
    return createElement(Animated.View, {
      style: {
        width: 100,
        height: 50,
        transform: [{ translateX: Animated.multiply(value, -1) }],
      },
    });
  }
  root.render(createElement(Owner));
  await root.whenCommitted();
  await vi.advanceTimersByTimeAsync(48);
  root.flush();
  await root.whenCommitted();
  expect((scene.root.children[0].fields.translation as number[])[0]).toBeCloseTo(-48);
  root.unmount();
  expect(completed).toHaveBeenCalledExactlyOnceWith({ finished: false });
  expect(vi.getTimerCount()).toBe(0);
  expect(scene.nodes.size).toBe(1);
});

it("maps event values and preserves offset listeners and sequence completion", async () => {
  vi.useFakeTimers();
  const value = new Animated.Value(1),
    listener = vi.fn(),
    done = vi.fn();
  const id = value.addListener(listener);
  value.setOffset(4);
  Animated.event([{ nativeEvent: { translation: value } }])({
    nativeEvent: { translation: 3 },
  });
  expect(value.__getValue()).toBe(7);
  value.flattenOffset();
  expect(value.__getValue()).toBe(7);
  value.removeListener(id);
  listener.mockClear();
  Animated.sequence([
    Animated.timing(value, { toValue: 2, duration: 32 }),
    Animated.timing(value, { toValue: 5, duration: 32 }),
  ]).start(done);
  await vi.advanceTimersByTimeAsync(80);
  expect(value.__getValue()).toBe(5);
  expect(done).toHaveBeenCalledExactlyOnceWith({ finished: true });
  expect(listener).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("Animated.FlatList and Animated.SectionList draw their items, as react-native-tab-view needs", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
    },
  });
  const { Text } = await import("../react-native/primitives");
  const { default: Reanimated } = await import("./reanimated");
  const label = (item: string) => createElement(Text, null, item);
  root.render(
    createElement(
      Animated.View,
      null,
      createElement(Animated.FlatList, {
        data: ["one", "two"],
        keyExtractor: (item: unknown) => String(item),
        renderItem: ({ item }: { item: unknown }) => label(String(item)),
        style: { height: 100 },
      }),
      createElement(Animated.SectionList, {
        sections: [{ data: ["three"] }],
        keyExtractor: (item: unknown) => String(item),
        renderItem: ({ item }: { item: unknown }) => label(String(item)),
        style: { height: 100 },
      }),
      createElement(Reanimated.FlatList, {
        data: ["four"],
        keyExtractor: (item: unknown) => String(item),
        renderItem: ({ item }: { item: unknown }) => label(String(item)),
        style: { height: 100 },
      }),
    ) as never,
  );
  await root.whenCommitted();
  const texts = [...scene.nodes.values()].map((node) => node.fields.text).filter(Boolean);
  expect(texts).toEqual(expect.arrayContaining(["one", "two", "three", "four"]));
  root.unmount();
});

it("attachNativeEvent returns a detach that does nothing and warns once", () => {
  const value = new Animated.Value(0);
  const first = Animated.attachNativeEvent({}, "onScroll", [
    { nativeEvent: { contentOffset: { x: value } } },
  ]);
  const second = Animated.attachNativeEvent({}, "onScroll", []);
  expect(() => first.detach()).not.toThrow();
  expect(() => second.detach()).not.toThrow();
  expect(value.__getValue()).toBe(0);
  expect(warnings.count("C06_ANIMATED_EVENT")).toBe(1);
});
it("preserves numeric derivations, interpolation type and mapped event fork lifetimes", () => {
  const input = new Animated.Value(-2);
  expect(input).toBeInstanceOf(Animated.Node);
  expect(Animated.modulo(input, 5).__getValue()).toBe(3);
  const interp = input.interpolate({ inputRange: [-2, 2], outputRange: [0, 8] });
  expect(interp).toBeInstanceOf(Animated.Interpolation);
  expect(interp.__getValue()).toBe(0);
  input.setValue(2);
  expect(interp.__getValue()).toBe(8);
  const clamped = Animated.diffClamp(input, 0, 5);
  expect(clamped.__getValue()).toBe(2);
  input.setValue(12);
  expect(clamped.__getValue()).toBe(5);
  input.setValue(10);
  expect(clamped.__getValue()).toBe(3);
  const order: string[] = [],
    first = () => order.push("source"),
    listener = () => order.push("fork");
  const event = new Animated.Event([{ nativeEvent: { value: input } }], {
    listener: first,
    useNativeDriver: true,
  });
  expect(Animated.forkEvent(event, listener)).toBe(event);
  event.__getHandler()({ nativeEvent: { value: 6 } });
  expect(input.__getValue()).toBe(6);
  expect(order).toEqual(["source", "fork"]);
  Animated.unforkEvent(event, listener);
  event.__getHandler()({ nativeEvent: { value: 7 } });
  expect(order).toEqual(["source", "fork", "source"]);
  expect(Animated.forkEvent(null, listener)).toBe(listener);
  const both = Animated.forkEvent(first, listener);
  if (typeof both !== "function") throw Error("Expected JS listener");
  both();
  expect(order.slice(-2)).toEqual(["source", "fork"]);
});
