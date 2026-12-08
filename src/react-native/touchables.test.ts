import { createElement as h, createRef, StrictMode, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import type { NativeViewHandle } from "./nativeViewHandle";
import { Pressable, Text, View } from "./primitives";
import { rokuColor } from "./styleSheet";
import { TouchableHighlight, TouchableOpacity, TouchableWithoutFeedback } from "./touchables";

const metrics = () => ({ lineHeight: 20, width: (value: string) => value.length * 7 });
function fixture(strictMode = false) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    input,
    strictMode,
    text: { prepare() {}, metrics },
  });
  let owner!: NativeHostContextValue;
  function Probe() {
    owner = useNativeHost();
    return null;
  }
  const node = (id: string) => [...scene.nodes.values()].find((node) => node.fields.id === id)!;
  return {
    scene,
    input,
    root,
    host: () => owner,
    node,
    background: (id: string) =>
      node(id).children.find((child) => child.type === "rectangle")?.fields.color,
    async render(element: ReactNode) {
      const tree = [h(Probe, { key: "probe" }), h(View, { key: "screen" }, element)];
      root.render(strictMode ? h(StrictMode, null, tree) : tree);
      await root.whenCommitted();
    },
    async focus(id: string, focused = true) {
      input.observeFocus(id, focused);
      await root.whenCommitted();
    },
    select() {
      input.dispatch({ key: "select", phase: "down" });
      input.dispatch({ key: "select", phase: "up" });
    },
    dispose() {
      root.unmount();
      input.dispose();
      expect(scene.nodes.size).toBe(1);
      expect(scene.listenerCount).toBe(0);
      expect(input.targetCount).toBe(0);
    },
  };
}

const warnings = developmentWarnings();

it("keeps short and held Select gestures consistent through press callback failures", async () => {
  const f = fixture();
  const events: string[] = [];
  try {
    await f.render(
      h(
        Pressable,
        {
          nativeID: "action",
          delayLongPress: 10,
          onPressIn: () => {
            events.push("in");
            throw new Error("press in threw");
          },
          onPressOut: async () => {
            events.push("out");
            throw new Error("press out rejected");
          },
          onPress: () => events.push("press"),
          onLongPress: async () => {
            events.push("long");
            throw new Error("long press rejected");
          },
        },
        h(Text, null, "Action"),
      ),
    );
    await f.focus("action");
    vi.useFakeTimers();
    f.select();
    expect(events).toEqual(["in", "out", "press"]);
    f.input.dispatch({ key: "select", phase: "down" });
    await vi.advanceTimersByTimeAsync(10);
    f.input.dispatch({ key: "select", phase: "up" });
    expect(events).toEqual(["in", "out", "press", "in", "long", "out"]);
    await Promise.resolve();
    expect(warnings.count("C07_PRESS_CALLBACK")).toBe(1);
  } finally {
    vi.useRealTimers();
    f.dispose();
  }
});

it.each([false, true])(
  "dims TouchableOpacity while focused and activates it on Select with StrictMode %s",
  async (strictMode) => {
    const f = fixture(strictMode),
      ref = createRef<NativeViewHandle>(),
      events: string[] = [];
    try {
      await f.render(
        h(
          TouchableOpacity,
          {
            ref,
            nativeID: "play",
            hasTVPreferredFocus: true,
            accessibilityRole: "button",
            style: { width: 120, height: 40, opacity: 0.9 },
            onFocus: () => events.push("focus"),
            onBlur: () => events.push("blur"),
            onPressIn: () => events.push("in"),
            onPressOut: () => events.push("out"),
            onPress: () => events.push("press"),
          },
          h(Text, null, "Play"),
        ),
      );
      await Promise.resolve();
      const node = f.node("play");
      expect(ref.current?.nativeID).toBe("play");
      expect(node.fields).toMatchObject({ focusable: true, gainFocus: true, opacity: 0.9 });
      expect(f.host().placement("play")?.accessibility?.role).toBe("button");
      await f.focus("play");
      expect(node.fields.opacity).toBe(0.2);
      f.select();
      expect(events).toEqual(["focus", "in", "out", "press"]);
      await f.focus("play", false);
      expect(node.fields.opacity).toBe(0.9);
      expect(events.at(-1)).toBe("blur");
    } finally {
      f.dispose();
    }
  },
);

it("uses activeOpacity, delayLongPress and disabled on TouchableOpacity", async () => {
  const f = fixture(),
    press = vi.fn(),
    longPress = vi.fn();
  const button = (disabled?: boolean) =>
    h(
      TouchableOpacity,
      {
        nativeID: "rate",
        activeOpacity: 0.6,
        disabled,
        delayLongPress: 0,
        style: { width: 120, height: 40 },
        onPress: press,
        onLongPress: longPress,
      },
      h(Text, null, "Rate"),
    );
  try {
    await f.render(button(true));
    expect(f.node("rate").fields.focusable).toBe(false);
    expect(f.host().placement("rate")?.accessibility?.state.disabled).toBe(true);
    await f.focus("rate");
    expect(f.node("rate").fields.opacity).toBeUndefined();
    f.select();
    expect(press).not.toHaveBeenCalled();

    await f.render(button());
    await f.root.whenCommitted();
    expect(f.node("rate").fields).toMatchObject({ focusable: true, opacity: 0.6 });
    f.input.dispatch({ key: "select", phase: "down" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    f.input.dispatch({ key: "select", phase: "up" });
    expect(longPress).toHaveBeenCalledTimes(1);
    expect(press).not.toHaveBeenCalled();
    f.select();
    expect(press).toHaveBeenCalledTimes(1);
  } finally {
    f.dispose();
  }
});

it("shows the TouchableHighlight underlay while focused and reports it", async () => {
  const f = fixture(),
    events: string[] = [];
  try {
    await f.render(
      h(
        TouchableHighlight,
        {
          nativeID: "episode",
          style: { width: 200, height: 50, backgroundColor: "#202020" },
          underlayColor: "#4488ff",
          activeOpacity: 0.5,
          onShowUnderlay: () => events.push("show"),
          onHideUnderlay: () => events.push("hide"),
          onFocus: () => events.push("focus"),
          onPress: () => events.push("press"),
        },
        h(Text, { nativeID: "title", style: { color: "white" } }, "Episode 1"),
      ),
    );
    expect(f.background("episode")).toBe(rokuColor("#202020"));
    expect(f.node("title").fields.opacity ?? 1).toBe(1);
    await f.focus("episode");
    expect(events).toEqual(["show", "focus"]);
    expect(f.background("episode")).toBe(rokuColor("#4488ff"));
    expect(f.node("title").fields.opacity).toBe(0.5);
    f.select();
    expect(events.at(-1)).toBe("press");
    await f.focus("episode", false);
    expect(events.at(-1)).toBe("hide");
    expect(f.background("episode")).toBe(rokuColor("#202020"));
    // A removed field is written as null.
    expect(f.node("title").fields.opacity ?? 1).toBe(1);
  } finally {
    f.dispose();
  }
});

it("honors TouchableHighlight's long-press delay and consumes the subsequent release", async () => {
  const f = fixture();
  const press = vi.fn();
  const longPress = vi.fn();
  try {
    await f.render(
      h(
        TouchableHighlight,
        { nativeID: "held", delayLongPress: 125, onPress: press, onLongPress: longPress },
        h(Text, null, "Hold"),
      ),
    );
    await f.focus("held");
    vi.useFakeTimers();
    f.input.dispatch({ key: "select", phase: "down" });
    vi.advanceTimersByTime(124);
    expect(longPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(longPress).toHaveBeenCalledTimes(1);
    f.input.dispatch({ key: "select", phase: "up" });
    expect(press).not.toHaveBeenCalled();
    f.select();
    expect(press).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
    f.dispose();
  }
});

it("keeps TouchableHighlight focus, underlay and Select live through observer faults", async () => {
  const f = fixture(),
    events: string[] = [];
  const failed = new Error("underlay observer unavailable");
  try {
    await f.render(
      h(
        TouchableHighlight,
        {
          nativeID: "episode",
          style: { width: 200, height: 50, backgroundColor: "#202020" },
          underlayColor: "#4488ff",
          onShowUnderlay: () => {
            events.push("show");
            throw failed;
          },
          onHideUnderlay: async () => {
            events.push("hide");
            throw failed;
          },
          onFocus: async () => {
            events.push("focus");
            throw failed;
          },
          onBlur: () => events.push("blur"),
          onPress: () => events.push("press"),
        },
        h(Text, null, "Episode 1"),
      ),
    );
    await f.focus("episode");
    expect(f.background("episode")).toBe(rokuColor("#4488ff"));
    f.select();
    await f.focus("episode", false);
    expect(f.background("episode")).toBe(rokuColor("#202020"));
    expect(events).toEqual(["show", "focus", "press", "hide", "blur"]);
    expect(warnings.count("C07_FOCUS_CALLBACK")).toBe(1);
  } finally {
    f.dispose();
  }
});

it("keeps the TouchableHighlight underlay hidden without a press handler", async () => {
  const f = fixture(),
    show = vi.fn();
  try {
    await f.render(
      h(
        TouchableHighlight,
        { nativeID: "static", style: { width: 100, height: 40 }, onShowUnderlay: show },
        h(Text, null, "Static"),
      ),
    );
    await f.focus("static");
    expect(show).not.toHaveBeenCalled();
    expect(f.background("static")).toBeUndefined();
  } finally {
    f.dispose();
  }
});

it("requires exactly one TouchableHighlight child, as React Native does", async () => {
  const f = fixture();
  try {
    await expect(
      f.render(h(TouchableHighlight, { nativeID: "two" }, h(Text, null, "A"), h(Text, null, "B"))),
    ).rejects.toThrow(/single React element child/);
  } finally {
    try {
      f.root.unmount();
    } catch {
      // The rejected render is reported again during retirement.
    }
    f.input.dispose();
  }
});

it("turns a View child of TouchableWithoutFeedback into the pressable without adding a node", async () => {
  const f = fixture(),
    ref = createRef<NativeViewHandle>(),
    press = vi.fn();
  const card = h(
    View,
    { ref, nativeID: "card", style: { width: 160, height: 90 } },
    h(Text, null, "Card"),
  );
  try {
    await f.render(card);
    const plainNodes = f.scene.nodes.size;
    const plainNode = f.node("card");
    expect(plainNode.fields.focusable).toBeUndefined();

    await f.render(
      h(
        TouchableWithoutFeedback,
        { onPress: press, accessibilityLabel: "Open card", ...{ style: { width: 2, height: 3 } } },
        card,
      ),
    );
    expect(f.scene.nodes.size).toBe(plainNodes);
    const node = f.node("card");
    expect(node.fields.focusable).toBe(true);
    expect(f.host().placement("card")?.local).toMatchObject({ width: 160, height: 90 });
    expect(ref.current?.nativeID).toBe("card");
    expect(f.host().placement("card")?.accessibility?.label).toBe("Open card");
    await f.focus("card");
    f.select();
    expect(press).toHaveBeenCalledTimes(1);

    // Without onPress it is not focusable, as in React Native.
    await f.render(h(TouchableWithoutFeedback, { onLongPress() {} }, card));
    expect(f.node("card").fields.focusable).toBe(false);
  } finally {
    f.dispose();
  }
});

it("wraps any other TouchableWithoutFeedback child in a pressable group", async () => {
  const f = fixture(),
    press = vi.fn();
  try {
    await f.render(
      h(
        TouchableWithoutFeedback,
        { nativeID: "wrapper", onPress: press },
        h(Text, { nativeID: "label" }, "More info"),
      ),
    );
    const wrapper = f.node("wrapper");
    expect(wrapper.type).toBe("group");
    expect(wrapper.fields.focusable).toBe(true);
    expect(wrapper.children.map((child) => child.fields.id)).toEqual(["label"]);
    await f.focus("wrapper");
    f.select();
    expect(press).toHaveBeenCalledTimes(1);
  } finally {
    f.dispose();
  }
});

it.each(["TouchableOpacity", "TouchableHighlight", "TouchableWithoutFeedback"] as const)(
  "releases %s input and native nodes when it unmounts during a held Select",
  async (kind) => {
    const f = fixture(true),
      press = vi.fn(),
      pressOut = vi.fn();
    const props = { nativeID: "held", onPress: press, onPressOut: pressOut };
    const child = h(View, { style: { width: 80, height: 40 } }, h(Text, null, "Held"));
    const element =
      kind === "TouchableOpacity"
        ? h(TouchableOpacity, props, child)
        : kind === "TouchableHighlight"
          ? h(TouchableHighlight, props, child)
          : h(TouchableWithoutFeedback, props, child);
    try {
      await f.render(element);
      await f.focus("held");
      f.input.dispatch({ key: "select", phase: "down" });
      await f.render(null);
      f.input.dispatch({ key: "select", phase: "up" });
      expect(press).not.toHaveBeenCalled();
      expect(f.input.targetCount).toBe(0);
      expect(f.scene.listenerCount).toBe(0);
    } finally {
      f.dispose();
    }
  },
);
