import { createElement, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";
import {
  BaseButton,
  Directions,
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
  PanGestureHandler,
  RectButton,
  State,
  TapGestureHandler,
  gestureHandlerRootHOC,
  ScrollView,
  FlatList,
  TouchableOpacity,
  createNativeWrapper,
  Swipeable,
} from "./gestureHandler";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const warnings = developmentWarnings();
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
  }
};
async function mount(element: ReactNode) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  root.render(element as never);
  await settle(root);
  return {
    scene,
    input,
    node: (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id),
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}
const label = (value: string) => createElement(Text, {}, value);

it("renders the children of the root view, the handlers and the detector", async () => {
  const pan = Gesture.Pan()
    .onStart(() => {})
    .enabled(true);
  const view = await mount(
    createElement(
      GestureHandlerRootView,
      { style: { flex: 1 } },
      createElement(
        PanGestureHandler,
        { onGestureEvent: () => {} },
        createElement(View, { nativeID: "panned" }, label("panned")),
      ),
      createElement(
        TapGestureHandler,
        {},
        createElement(View, { nativeID: "tapped" }, label("tapped")),
      ),
      createElement(
        GestureDetector,
        { gesture: Gesture.Simultaneous(pan, Gesture.Tap()) },
        createElement(View, { nativeID: "detected" }, label("detected")),
      ),
    ),
  );
  try {
    for (const id of ["panned", "tapped", "detected"]) expect(view.node(id), id).toBeDefined();
  } finally {
    view.dispose();
  }
});

it.each([
  { style: undefined, expectedHeight: 600 },
  { style: { height: 120 }, expectedHeight: 120 },
])(
  "lays out a scroll viewport under the root view ($expectedHeight)",
  async ({ style, expectedHeight }) => {
    const view = await mount(
      createElement(
        GestureHandlerRootView,
        { style },
        createElement(
          View,
          { style: { flex: 1 } },
          createElement(
            ScrollView,
            { nativeID: "viewport" },
            createElement(View, { style: { height: 900 } }, label("Gallery")),
          ),
        ),
      ),
    );
    try {
      expect(view.node("viewport")?.fields.clippingRect).toEqual([0, 0, 800, expectedHeight]);
    } finally {
      view.dispose();
    }
  },
);

it("wraps a root component so it still fills the screen", async () => {
  const Wrapped = gestureHandlerRootHOC(({ title }: { title: string }) =>
    createElement(View, { nativeID: "inner" }, label(title)),
  );
  expect(Wrapped.displayName).toContain("gestureHandlerRootHOC");
  const view = await mount(createElement(Wrapped, { title: "hello" }));
  try {
    expect(view.node("inner")).toBeDefined();
  } finally {
    view.dispose();
  }
});

it("never calls a gesture callback and exposes the library constants", () => {
  const callback = vi.fn();
  const gesture = Gesture.Pan().onBegin(callback).onUpdate(callback).onEnd(callback);
  expect(gesture.minDistance(10).activeOffsetX([-5, 5])).toBeDefined();
  expect(callback).not.toHaveBeenCalled();
  expect(State.ACTIVE).toBe(4);
  expect(Directions.LEFT).toBe(2);
  expect(Object.isFrozen(State)).toBe(true);
});

it.each(["legacy", "detector"] as const)(
  "warns for a %s touch handler and keeps its remote button usable",
  async (kind) => {
    const activated = vi.fn();
    const pressed = vi.fn();
    const button = createElement(
      RectButton,
      { nativeID: "gesture-button", style: { width: 100, height: 40 }, onPress: pressed },
      label("Open"),
    );
    const disabled = await mount(
      createElement(PanGestureHandler, { enabled: false }, label("Idle")),
    );
    disabled.dispose();
    expect(warnings.count("C32_PLATFORM_API")).toBe(0);
    const handler =
      kind === "legacy"
        ? createElement(PanGestureHandler, { onGestureEvent: activated }, button)
        : createElement(GestureDetector, { gesture: Gesture.Tap().onStart(activated) }, button);
    const additional =
      kind === "legacy"
        ? createElement(TapGestureHandler)
        : createElement(GestureDetector, { gesture: Gesture.Pan() });
    const view = await mount(createElement(View, {}, handler, additional));
    try {
      expect(view.node("gesture-button")?.fields.focusable).toBe(true);
      view.input.observeFocus("gesture-button", true);
      view.input.dispatch({ key: "select", phase: "down" });
      view.input.dispatch({ key: "select", phase: "up" });
      expect(pressed).toHaveBeenCalledTimes(1);
      expect(activated).not.toHaveBeenCalled();
      expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    } finally {
      view.dispose();
    }
  },
);

it("makes buttons that Select presses, and ignores them when disabled", async () => {
  const pressed: string[] = [];
  const view = await mount(
    createElement(
      View,
      {},
      createElement(
        RectButton,
        {
          nativeID: "rect",
          style: { width: 100, height: 40 },
          onPress: () => pressed.push("rect"),
        },
        label("rect"),
      ),
      createElement(
        BaseButton,
        {
          nativeID: "off",
          enabled: false,
          style: { width: 100, height: 40 },
          onPress: () => pressed.push("off"),
        },
        label("off"),
      ),
      createElement(Pressable, { nativeID: "plain", style: { width: 100, height: 40 } }),
    ),
  );
  try {
    expect(view.node("rect")?.fields.focusable).toBe(true);
    expect(view.node("off")?.fields.focusable).not.toBe(true);
    view.input.observeFocus("rect", true);
    view.input.dispatch({ key: "select", phase: "down" });
    view.input.dispatch({ key: "select", phase: "up" });
    expect(pressed).toEqual(["rect"]);
  } finally {
    view.dispose();
  }
});

it("is not awaitable by accident and offers the drop-in components", async () => {
  const pan = Gesture.Pan()
    .onStart(() => {})
    .enabled(true);
  expect((pan as { then?: unknown }).then).toBeUndefined();
  await expect(Promise.resolve(pan)).resolves.toBe(pan);
  expect(ScrollView).toBeTypeOf("object");
  expect(FlatList).toBeTypeOf("object");
  expect(TouchableOpacity).toBeDefined();
  expect(createNativeWrapper(Swipeable)).toBe(Swipeable);
});
