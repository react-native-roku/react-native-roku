import { createElement, type ReactNode } from "react";
import { expect, it } from "vitest";
import { Animated, Value } from "../animation/legacyAnimated";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: () => 10 }),
};

function fixture() {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    text,
    viewport: { width: 800, height: 600 },
    graphics: { effects: true },
  });
  return {
    root,
    nodes: () => [...scene.nodes.values()],
    rectangles: () => [...scene.nodes.values()].filter(({ type }) => type === "rectangle"),
    render: async (style: Record<string, unknown>, ...children: ReactNode[]) => {
      root.render(
        createElement(
          View,
          { style: { width: 80, height: 40, borderRadius: 8, ...style } },
          ...children,
        ),
      );
      await root.whenCommitted();
    },
  };
}

const child = () =>
  createElement(View, { style: { width: 10, height: 10, backgroundColor: "red" } });

// About 250 rounded Rectangles fit in one frame on OS 16. The next one turned
// everything drawn before it black, and Rectangles without paint counted.
it.each([
  { box: "a View with children", children: [child()] },
  { box: "a View without children", children: [] },
])("keeps an unpainted rounded surface out of the frame: $box", async ({ children }) => {
  const { root, rectangles, nodes, render } = fixture();
  const surface = () => rectangles().find((node) => node.fields.color !== "0xFF0000FF")!;
  try {
    await render({}, ...children);
    const clear = surface();
    expect(clear.fields.visible).toBe(false);
    const mounted = nodes().length;

    await render({ backgroundColor: "#ffffff13" }, ...children);
    expect(surface()).toBe(clear);
    expect(clear.fields.color).toBe("0xFFFFFF13");
    expect(clear.fields.visible).not.toBe(false);

    await render({ backgroundColor: "#ffffff00" }, ...children);
    expect(clear.fields.visible).toBe(false);

    await render(
      { backgroundColor: "transparent", borderWidth: 2, borderColor: "white" },
      ...children,
    );
    expect(surface()).toBe(clear);
    expect(clear.fields.visible).not.toBe(false);

    await render({ borderWidth: 2, borderColor: "transparent" }, ...children);
    expect(clear.fields.visible).toBe(false);
    expect(nodes()).toHaveLength(mounted);
  } finally {
    root.unmount();
  }
});

it.each(["backgroundColor", "borderColor"])(
  "shows an unpainted rounded surface as its %s animates in",
  async (color) => {
    const { root, rectangles } = fixture();
    const paint = new Value(0);
    const style = {
      width: 80,
      height: 40,
      borderRadius: 8,
      borderWidth: 2,
      borderColor: "transparent",
      [color]: paint.interpolate({
        inputRange: [0, 1],
        outputRange: ["rgba(255, 0, 0, 0)", "rgba(255, 0, 0, 1)"],
      }),
    };
    try {
      root.render(createElement(Animated.View, { style }));
      await root.whenCommitted();
      expect(rectangles().map(({ fields }) => fields.visible)).toEqual([false]);
      root.runSync(() => paint.setValue(0.5));
      await root.whenCommitted();
      expect(rectangles()[0].fields.visible).not.toBe(false);
    } finally {
      root.unmount();
    }
  },
);
