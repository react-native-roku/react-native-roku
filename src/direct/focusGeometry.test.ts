import { createElement as h } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { DirectPlacements } from "./placements";
import { createDirectReconciler } from "./reconciler";
import { DirectScene } from "./scene";

it("preserves directional searches across background colour changes and invalidates them for motion", () => {
  const scene = new DirectScene(new RecordingSceneGraph(), {
    viewport: { width: 200, height: 100 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 8 }) },
  });
  const placements = new DirectPlacements();
  scene.beforeFields = (nodes, retired) => placements.reserve(nodes, retired);
  scene.published = (nodes, retired) => {
    placements.publish(nodes, retired);
  };
  const root = createDirectReconciler(scene);
  const render = (color: string, left: number) =>
    root.render(
      h("group", {
        fields: { id: "card" },
        layout: { id: "card", nativeTag: 42, style: { width: 32, height: 16, left } },
        backgroundFields: { color },
      }),
    );
  render("0xff0000ff", 0);
  const before = placements.get("card")!;
  expect(placements.navigationChanged).toBe(true);
  render("0x000000ff", 0);
  expect(placements.navigationChanged).toBe(false);
  expect(placements.tag("card")).toBe(42);
  render("0x000000ff", 10);
  expect(placements.navigationChanged).toBe(true);
  expect(before.global.x).toBe(0);
  expect(placements.get("card")?.global.x).toBe(10);
  root.unmount();
  expect(placements.tag("card")).toBeUndefined();
});
