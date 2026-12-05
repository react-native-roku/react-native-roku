import { expect, test } from "vitest";
import { RecordingSceneGraph } from "./RecordingSceneGraph";

test("strict mode rejects node types the Roku SDK does not define", () => {
  const scene = new RecordingSceneGraph();
  expect(() => scene.create("Lable")).toThrow(/node type "Lable" is not defined/);
  expect(scene.create("label").type).toBe("label");
  expect(scene.create("RNRTextRaster").type).toBe("RNRTextRaster");
});

test("strict mode rejects misspelled fields and non-finite numbers", () => {
  const scene = new RecordingSceneGraph();
  const label = scene.create("label");
  scene.set(label, "text", "ok");
  scene.set(label, "translation", [10, 20]);
  expect(() => scene.set(label, "txet", "typo")).toThrow(/has no field "txet"/);
  expect(() => scene.set(label, "translation", [Number.NaN, 0])).toThrow(/non-finite/);
  expect(() => scene.set(label, "opacity", Infinity)).toThrow(/non-finite/);
  const task = scene.create("RNRTextRasterTask");
  scene.set(task, "control", "RUN");
  scene.set(task, "command", "{}");
  expect(() => scene.set(task, "translation", [0, 0])).toThrow(/has no field "translation"/);
});

test("components inherit their base node's fields", () => {
  const scene = new RecordingSceneGraph();
  const control = scene.create("RNRAppControl");
  scene.set(control, "focusSampleTicket", 1);
  scene.set(control, "visible", false);
  expect(control.fields).toEqual({ focusSampleTicket: 1, visible: false });
  const audio = scene.create("RNRAudio");
  scene.set(audio, "rnrPausedSeek", 4);
  scene.set(audio, "autoplayAfterSeek", false);
  expect(() => scene.set(audio, "focusSampleTicket", 1)).toThrow(/has no field/);
});

test("Font handles are opaque to strict field validation", () => {
  const scene = new RecordingSceneGraph();
  const font = scene.create("font");
  const label = scene.create("label");
  const sibling = scene.create("group");
  scene.insert(scene.root, font);
  scene.insert(scene.root, sibling);
  sibling.fields.opacity = Number.NaN;

  scene.set(label, "font", font);
  expect(label.fields.font).toBe(font);
  expect(() => scene.set(font, "size", Infinity)).toThrow(/non-finite/);
  expect(() => scene.set(label, "font", { type: "font", size: Infinity })).toThrow(/non-finite/);
});

test("strict mode can be turned off for synthetic node types", () => {
  const scene = new RecordingSceneGraph({ strict: false });
  const node = scene.create("Synthetic");
  scene.set(node, "anything", Number.NaN);
  expect(node.fields.anything).toBeNaN();
});
