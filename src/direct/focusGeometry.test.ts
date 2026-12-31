import { createElement as h } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { Element } from "./node";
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

it("reuses clean sibling world geometry, with immutable snapshots after an ancestor moves or hides", () => {
  const scene = new DirectScene(new RecordingSceneGraph(), {
    viewport: { width: 200, height: 100 },
    text: { prepare() {}, metrics: () => ({ width: () => 8, lineHeight: 16 }) },
  });
  const registry = new DirectPlacements();
  scene.beforeFields = (nodes, retired) => registry.reserve(nodes, retired);
  scene.published = (nodes, retired) => {
    registry.publish(nodes, retired);
  };
  const root = createDirectReconciler(scene);
  const child = (id: string) => h("group", { layout: { id, style: { width: 10, height: 10 } } });
  const fixed = child("fixed"),
    moving = child("moving");
  const render = (position: number, visible: boolean) =>
    root.render(
      h(
        "group",
        null,
        fixed,
        h(
          "group",
          {
            fields: { visible },
            layout: {
              id: "ancestor",
              style: { position: "absolute", left: position, top: 0, width: 20, height: 20 },
            },
          },
          moving,
        ),
      ),
    );
  render(5, true);
  const stable = registry.get("fixed")!,
    first = registry.get("moving")!;
  // A scroll presentation writes before React confirms the same value.
  const ancestor = registry.get("ancestor")!.node as Element;
  scene.port.set(ancestor.ref!, "translation", [18, 0]);
  ancestor.applied.translation = [18, 0];
  registry.presentationChanged(ancestor);
  render(18, true);
  expect(registry.get("fixed")).toBe(stable);
  expect(registry.get("moving")!.global.x).toBe(18);
  expect(first.global.x).toBe(5);
  render(18, false);
  expect(registry.get("moving")!.visible).toBe(false);
  expect(first.visible).toBe(true);
  root.unmount();
});

it("refreshes accessible names on a text edit and pointer eligibility on an ancestor edit", () => {
  const scene = new DirectScene(new RecordingSceneGraph(), {
    viewport: { width: 200, height: 100 },
    text: { prepare() {}, metrics: () => ({ width: () => 8, lineHeight: 16 }) },
  });
  const placements = new DirectPlacements();
  scene.beforeFields = (nodes, retired) => placements.reserve(nodes, retired);
  scene.published = (nodes, retired) => {
    placements.publish(nodes, retired);
  };
  const root = createDirectReconciler(scene);
  const render = (scalarText: string, pointerEvents: string) =>
    root.render(
      h(
        "group",
        { layout: { id: "owner", pointerEvents } },
        h("group", { layout: { id: "title", scalarText, style: { width: 40, height: 20 } } }),
      ),
    );
  try {
    render("First", "auto");
    expect(placements.get("owner")!.accessibilityLabel).toBe("First");
    const title = placements.get("title")!;
    render("Later", "auto");
    expect(placements.get("owner")!.accessibilityLabel).toBe("Later");
    expect(placements.get("title")!.world).toBe(title.world);
    render("Later", "none");
    expect(placements.get("title")!.pointerEvents).toBe("none");
    expect(title.pointerEvents).not.toBe("none");
  } finally {
    root.unmount();
  }
});
