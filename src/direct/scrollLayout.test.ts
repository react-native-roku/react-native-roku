import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { DirectScene } from "./scene";
import type { LayoutStyle } from "../layout/flexLayout";

it("moves a retained layer's offset between Yoga and native translation when its baseline ancestry changes", () => {
  const scene = new DirectScene(new RecordingSceneGraph(), {
    viewport: { width: 600, height: 300 },
    text: { prepare() {}, metrics: () => ({ width: () => 8, lineHeight: 16 }) },
  });
  const row = { width: 240, height: 100, flexDirection: "row", alignItems: "flex-start" };
  const aligned = scene.create("group", { layout: { style: row } });
  const other = scene.create("group", { layout: { style: { width: 240, height: 100 } } });
  const branch = scene.create("group", { layout: { style: { width: 80, height: 50 } } });
  const make = (style: LayoutStyle, x: number, y: number) => ({
    layout: { style, scrollTranslation: [x, y] as const },
  });
  const style = { width: 80, height: 50, left: 2, top: 3 };
  const layer = scene.create("group", make(style, -4, -8));
  scene.insert(scene.root, aligned);
  scene.insert(scene.root, other);
  scene.insert(aligned, branch);
  scene.insert(branch, layer);
  scene.flush();
  const check = (byYoga: boolean, x: number, y: number) => {
    expect(layer.scrollByYoga).toBe(byYoga);
    expect(layer.layout!.style.left).toBe(byYoga ? style.left + x : style.left);
    expect(layer.layout!.style.top).toBe(byYoga ? style.top + y : style.top);
    const { x: left, y: top } = layer.rect!;
    expect(layer.applied.translation).toEqual(byYoga ? [left, top] : [left + x, top + y]);
  };
  check(false, -4, -8);
  // A render can reuse and mutate the same authored style object.
  row.alignItems = "baseline";
  scene.update(aligned, { layout: { style: row } });
  scene.flush();
  check(true, -4, -8);
  scene.update(layer, make(style, -5, -10));
  scene.flush();
  check(true, -5, -10);
  scene.insert(other, branch);
  scene.flush();
  check(false, -5, -10);
  expect(aligned.scrollLayers).toBeUndefined();
  scene.insert(aligned, branch);
  scene.flush();
  check(true, -5, -10);
  scene.update(layer, { layout: { style } });
  scene.flush();
  expect(aligned.scrollLayers).toBeUndefined();
  expect(layer.applied.translation).toEqual([layer.rect!.x, layer.rect!.y]);
  scene.update(layer, make(style, -1, -2));
  scene.flush();
  check(true, -1, -2);
  scene.remove(aligned, branch);
  scene.flush();
  expect(scene.root.scrollLayers).toBeUndefined();
});
