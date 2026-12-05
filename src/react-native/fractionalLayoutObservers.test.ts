import { createElement as h } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { View } from "./primitives";

it("publishes fractional onLayout changes that share the same 720p pixel", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 1920, height: 1080 },
    uiResolution: {
      width: 1280,
      height: 720,
      scale: 2 / 3,
      pixelScale: [2 / 3, 2 / 3],
      offset: [0, 0],
    },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (text) => text.length * 7 }) },
  });
  const layouts: unknown[] = [];
  const draw = (width: number) =>
    root.render(
      h(View, {
        nativeID: "panel",
        style: { width, height: 84.5 },
        onLayout: (event) => {
          layouts.push((event as { nativeEvent: { layout: unknown } }).nativeEvent.layout);
        },
      }),
    );
  try {
    draw(360);
    await root.whenCommitted();
    draw(460);
    await root.whenCommitted();
    draw(460.25);
    await root.whenCommitted();
    expect(layouts).toEqual([
      { x: 0, y: 0, width: 360, height: 84.5 },
      { x: 0, y: 0, width: 460, height: 84.5 },
      { x: 0, y: 0, width: 460.25, height: 84.5 },
    ]);
  } finally {
    root.unmount();
  }
});
