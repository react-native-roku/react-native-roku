import { createElement, createRef, type ReactNode } from "react";
import { expect, it } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Text, View } from "./primitives";
import * as main from "./gestureHandler";
import ReanimatedSwipeable, {
  ReanimatedSwipeable as named,
  Swipeable,
  SwipeDirection,
  type SwipeableMethods,
} from "./gestureHandlerSwipeable";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { developmentWarnings } from "../host/degrade.fixture";

const warnings = developmentWarnings();
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
async function mount(element: ReactNode) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  root.render(element as never);
  for (let index = 0; index < 4; index++) {
    await root.whenCommitted();
    root.flush();
  }
  return {
    scene,
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

it("a swipeable row draws its children, no action panels, one warning, and its methods do nothing", async () => {
  expect(named).toBe(ReanimatedSwipeable);
  expect(Swipeable).toBe(ReanimatedSwipeable);
  expect(main.Swipeable).toBe(ReanimatedSwipeable);
  expect(SwipeDirection.LEFT).toBe("left");
  const ref = createRef<SwipeableMethods>();
  const view = await mount(
    createElement(
      View,
      {},
      createElement(
        ReanimatedSwipeable,
        {
          ref,
          renderLeftActions: () => createElement(Text, { nativeID: "left" }, "left"),
          renderRightActions: () => createElement(Text, { nativeID: "right" }, "right"),
        },
        createElement(Text, { nativeID: "row" }, "row"),
      ),
      createElement(ReanimatedSwipeable, {}, createElement(Text, { nativeID: "row-2" }, "row 2")),
    ),
  );
  try {
    const ids = [...view.scene.nodes.values()].map((node) => node.fields.id);
    expect(ids).toContain("row");
    expect(ids).toContain("row-2");
    expect(ids).not.toContain("left");
    expect(ids).not.toContain("right");
    expect(() => {
      ref.current!.openLeft();
      ref.current!.openRight();
      ref.current!.close();
      ref.current!.reset();
    }).not.toThrow();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  } finally {
    view.dispose();
  }
});
