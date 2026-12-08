import { createElement as h, StrictMode, useState } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { markPressableElement, markPressableStyle } from "./compilerPressable";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Pressable, Text, View } from "./primitives";

const metrics = () => ({ lineHeight: 20, width: (value: string) => value.length * 7 });
function fixture(strictMode: boolean) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 1280, height: 720 },
    input,
    strictMode,
    text: { prepare() {}, metrics },
  });
  return {
    scene,
    input,
    root,
    dispose() {
      root.unmount();
      input.dispose();
      expect(scene.nodes.size).toBe(1);
      expect(scene.listenerCount).toBe(0);
      expect(input.targetCount).toBe(0);
    },
  };
}

const CARDS = 8;
const resting = markPressableStyle({ width: 100, height: 40, backgroundColor: "blue" });
const focusedStyle = markPressableStyle({ width: 100, height: 40, backgroundColor: "white" });
const labels = Array.from({ length: CARDS }, (_, index) => h(Text, null, `Card ${index}`));
const compiledKeys = ["nativeID", "accessibilityRole"] as const;

// A shelf whose parent re-renders on every focus move, as a typical TV screen
// does when it stores the focused index in state.
function measureFocusMove(compiled: boolean, strictMode: boolean) {
  const f = fixture(strictMode);
  let owner!: NativeHostContextValue;
  let styleCalls = 0;
  const pressed: number[] = [];
  function Probe() {
    owner = useNativeHost();
    return null;
  }
  function Shelf() {
    const [current, setCurrent] = useState(0);
    return h(
      View,
      { style: { flexDirection: "row", width: 1280, height: 60 } },
      h(Probe),
      Array.from({ length: CARDS }, (_, index) => {
        const card = h(
          Pressable,
          {
            key: index,
            nativeID: `card-${index}`,
            accessibilityRole: "button",
            style: ({ focused }) => {
              styleCalls++;
              return focused ? focusedStyle : resting;
            },
            onFocus: () => setCurrent(index),
            onPress: () => pressed.push(index * 10 + current),
          },
          labels[index],
        );
        return compiled ? markPressableElement(card, compiledKeys) : card;
      }),
    );
  }
  const hostProps = () =>
    Array.from({ length: CARDS }, (_, index) => owner.placement(`card-${index}`)?.node?.props);
  return {
    f,
    pressed,
    async mount() {
      f.root.render(strictMode ? h(StrictMode, null, h(Shelf)) : h(Shelf));
      await f.root.whenCommitted();
      f.input.observeFocus("card-0", true);
      await f.root.whenCommitted();
    },
    async move(to: number) {
      const before = hostProps();
      styleCalls = 0;
      f.input.observeFocus(`card-${to}`, true);
      await f.root.whenCommitted();
      const after = hostProps();
      return {
        styleCalls,
        replacedHostProps: after.filter((props, index) => props !== before[index]).length,
      };
    },
  };
}

it.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
])(
  "keeps the focus-move render and host update counts with compiler tag %s and StrictMode %s",
  async (compiled, strictMode) => {
    const shelf = measureFocusMove(compiled, strictMode);
    try {
      await shelf.mount();
      const move = await shelf.move(1);
      // Every card re-renders because the parent owns the focused index.
      // StrictMode calls each render twice in development.
      expect(move.styleCalls).toBe((strictMode ? 2 : 1) * CARDS);
      // Compiled cards keep their committed host props unless their own
      // style changed: only the card losing focus and the card gaining it.
      expect(move.replacedHostProps).toBe(compiled ? 2 : CARDS);
      const back = await shelf.move(0);
      expect(back.replacedHostProps).toBe(compiled ? 2 : CARDS);
      // Handlers read the latest committed props even when output is reused.
      shelf.f.input.dispatch({ key: "select", phase: "down" });
      shelf.f.input.dispatch({ key: "select", phase: "up" });
      expect(shelf.pressed).toEqual([0]);
      await shelf.move(3);
      shelf.f.input.dispatch({ key: "select", phase: "down" });
      shelf.f.input.dispatch({ key: "select", phase: "up" });
      expect(shelf.pressed).toEqual([0, 33]);
    } finally {
      shelf.f.dispose();
    }
  },
);
