import { expect, it } from "vitest";
import { RoutedSceneGraph } from "./FocusRouterModel";

it("waits for the native focus write, then delivers focus observations independently of keys", () => {
  const renders: Array<() => void> = [],
    reports: Array<() => void> = [],
    keys: unknown[] = [];
  const scene = new RoutedSceneGraph((event) => keys.push(event), {
    render: (work) => renders.push(work),
    observeFocus: (work) => reports.push(work),
    classicHandler: true,
  });
  const a = scene.create("group"),
    b = scene.create("group");
  scene.set(a, "id", "a");
  scene.set(b, "id", "b");
  scene.insert(scene.root, a);
  scene.insert(scene.root, b);
  const seen: unknown[] = [];
  scene.subscribe(a, "focusedChild", (value) => seen.push(value));
  scene.set(a, "gainFocus", true);
  scene.router.press("right");
  expect(scene.router.lostKeys).toBe(1);
  renders.shift()!();
  expect(scene.router.physical?.fields.id).toBe("a");
  scene.router.press("right");
  scene.router.flush();
  expect(keys).toHaveLength(1);
  expect(seen).toEqual([]);
  reports.shift()!();
  expect(seen).toEqual(["a"]);
  scene.set(b, "gainFocus", true);
  scene.remove(scene.root, b);
  renders.shift()!();
  expect(scene.router.physical?.fields.id).toBe("a");
  scene.remove(scene.root, a);
  renders.shift()!();
  scene.router.press("left");
  expect(scene.router.lostKeys).toBe(2);
});
