import { createElement as h, useRef, useState, type EffectCallback } from "react";
import { expect, it, vi } from "vitest";

// Counts the hooks the renderer's own components run, so a change that adds
// hooks or effects to every card shows up here. Effect callbacks are counted
// when React actually runs them, not only when the hook is called.
const counts = vi.hoisted(() => ({ hooks: 0, effectRuns: 0 }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  const counted = <T extends (...args: never[]) => unknown>(hook: T): T =>
    ((...args: never[]) => {
      counts.hooks++;
      return hook(...args);
    }) as T;
  const effect =
    (hook: (create: EffectCallback, deps?: unknown[]) => void) =>
    (create: EffectCallback, deps?: unknown[]) => {
      counts.hooks++;
      hook(() => {
        counts.effectRuns++;
        return create();
      }, deps);
    };
  return {
    ...actual,
    useContext: counted(actual.useContext),
    useId: counted(actual.useId),
    useMemo: counted(actual.useMemo),
    useRef: counted(actual.useRef),
    useState: counted(actual.useState),
    useImperativeHandle: counted(actual.useImperativeHandle),
    useEffect: effect(actual.useEffect),
    useLayoutEffect: effect(actual.useLayoutEffect),
    useInsertionEffect: effect(actual.useInsertionEffect),
  };
});

import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { markPressableElement, markPressableStyle } from "./compilerPressable";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";

const CARDS = 24;
const card = (index: number, color: string) => ({
  position: "absolute" as const,
  left: (index % 6) * 300,
  top: Math.floor(index / 6) * 200,
  width: 280,
  height: 180,
  backgroundColor: color,
});
// What the application compiler emits for the benchmark catalog: card styles
// that are marked and cached per card, and one label element per card.
const resting = Array.from({ length: CARDS }, (_, index) =>
  markPressableStyle(card(index, "blue")),
);
const focused = Array.from({ length: CARDS }, (_, index) =>
  markPressableStyle(card(index, "white")),
);
const labels = Array.from({ length: CARDS }, (_, index) =>
  h(Text, { style: { width: 280, height: 40, color: "black" } }, `Card ${index}`),
);
const compiledKeys = ["nativeID", "accessibilityRole", "accessibilityLabel"] as const;

// The benchmark catalog (benchmarks/shelf/react/src/CatalogScreen.tsx): the
// parent keeps the focused index in state, and every card has a style
// function, an inline ref callback and inline handlers.
function measureFocusMoves(compiled: boolean) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 1920, height: 1080 },
    input,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
    },
  });
  let styleCalls = 0;
  const refCalls: Array<[number, boolean]> = [];
  const focusCalls: number[] = [];
  function Catalog() {
    const [active, setActive] = useState(0);
    const cards = useRef<unknown[]>([]);
    return h(
      View,
      { style: { width: 1920, height: 1080 } },
      h(Text, { nativeID: "selection" }, `Card ${active}`),
      Array.from({ length: CARDS }, (_, index) => {
        const element = h(
          Pressable,
          {
            key: index,
            ref: (node: unknown) => {
              cards.current[index] = node;
              refCalls.push([index, node !== null]);
            },
            nativeID: `card-${index}`,
            accessibilityRole: "button",
            accessibilityLabel: `Card ${index}`,
            onFocus: () => {
              focusCalls.push(index);
              setActive(index);
            },
            onPress: () => undefined,
            style: ({ focused: isFocused }: { focused: boolean }) => {
              styleCalls++;
              return compiled
                ? isFocused
                  ? focused[index]
                  : resting[index]
                : card(index, isFocused ? "white" : "blue");
            },
          },
          compiled
            ? labels[index]
            : h(Text, { style: { width: 280, height: 40 } }, `Card ${index}`),
        );
        return compiled ? markPressableElement(element, compiledKeys) : element;
      }),
    );
  }
  return {
    scene,
    input,
    root,
    refCalls,
    focusCalls,
    async mount() {
      root.render(h(Catalog));
      await root.whenCommitted();
      input.observeFocus("card-0", true);
      await root.whenCommitted();
    },
    async move(to: number) {
      Object.assign(counts, { hooks: 0, effectRuns: 0 });
      const operations = scene.operations.length;
      styleCalls = 0;
      refCalls.length = 0;
      focusCalls.length = 0;
      input.observeFocus(`card-${to}`, true);
      await root.whenCommitted();
      return {
        pressableRenders: styleCalls,
        hooks: counts.hooks,
        effectRuns: counts.effectRuns,
        fieldWrites: scene.operations.slice(operations).filter((op) => op.operation === "set")
          .length,
      };
    },
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

it.each([
  // A Pressable runs 8 hooks per render (it ran 12 before its per-instance
  // state moved into one memoized object and its identity stopped using
  // useId). Uncompiled cards add 5 hooks for their label Text, and the rest
  // is the parent and the selection label. Per move: 421 uncompiled and 301
  // compiled at first, 325 and 205 now.
  [false, 325],
  [true, 205],
])(
  "keeps the hooks and effects per focus move of 24 cards small (compiled %s)",
  async (compiled, hookBudget) => {
    const shelf = measureFocusMoves(compiled);
    try {
      await shelf.mount();
      await shelf.move(1);
      const move = await shelf.move(2);
      // Every card renders because the parent owns the focused index.
      expect(move.pressableRenders).toBe(CARDS);
      expect(move.hooks).toBeLessThanOrEqual(hookBudget);
      // One insertion effect per card publishes its newest handlers, and the
      // inline ref callbacks detach and attach again for every card.
      expect(move.effectRuns).toBe(CARDS);
      // The two cards that changed focus are the only ones with host writes.
      expect(move.fieldWrites).toBeLessThanOrEqual(3);
      expect(shelf.refCalls.length).toBe(CARDS * 2);
      expect(shelf.focusCalls).toEqual([2]);
    } finally {
      shelf.dispose();
    }
  },
);
