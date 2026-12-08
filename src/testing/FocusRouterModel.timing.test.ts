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

it("applies a prepared field write to a named Font among anonymous drawing faces", () => {
  const scene = new RoutedSceneGraph(() => {});
  const first = scene.create("group");
  const second = scene.create("group");
  const anonymous = scene.create("font");
  const named = scene.create("font");
  scene.set(first, "id", "first");
  scene.set(second, "id", "second");
  scene.set(named, "id", "named");
  for (const node of [first, anonymous, named, second]) scene.insert(scene.root, node);
  scene.router.setFocus(first);
  scene.publishFocusTable(
    JSON.stringify({
      gen: 0,
      seq: 0,
      ack: 0,
      focus: "first",
      full: true,
      nodes: {
        first: { dirs: ["", "", "", "second"] },
        second: { dirs: [], gain: [{ node: "named", fields: { size: 28 } }] },
      },
    }),
  );

  expect(scene.router.press("right")).toMatchObject({ moved: true, focus: "second" });
  expect(named.fields.size).toBe(28);
  expect(anonymous.fields.size).toBeUndefined();
});
