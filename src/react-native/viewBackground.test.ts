import { createElement as h, useEffect } from "react";
import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, View } from "./primitives";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) };
const warnings = developmentWarnings();

// A View that turned black behind a video replaced the video, which then
// started again from its first position.
it.each([
  { name: "one child", count: 1, style: {} },
  { name: "several children", count: 3, style: {} },
  { name: "a border", count: 1, style: { borderWidth: 2, borderColor: "white" } },
  { name: "rounded corners", count: 1, style: { borderRadius: 8 } },
  { name: "square fallback", count: 1, style: { borderRadius: 8 }, effects: false },
  {
    name: "a bordered Pressable without effects",
    count: 1,
    style: { borderRadius: 8, borderWidth: 2, borderColor: "white" },
    type: Pressable,
    effects: false,
  },
  { name: "a press observer", count: 2, style: {}, props: { onPressIn() {} } },
  {
    name: "a bordered Pressable",
    count: 1,
    style: { borderWidth: 2, borderColor: "white" },
    type: Pressable,
  },
])("keeps the children of a View whose background appears and leaves: $name", async (entry) => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    input,
    text,
    viewport: { width: 640, height: 360 },
    graphics: { effects: entry.effects ?? true },
  });
  const events: string[] = [];
  const Child = ({ id }: { id: string }) => {
    useEffect(() => {
      events.push(`mount ${id}`);
      return () => void events.push(`unmount ${id}`);
    }, [id]);
    return h(Pressable, { nativeID: id, style: { width: 20, height: 20 } });
  };
  const ids = Array.from({ length: entry.count }, (_, index) => `child-${index}`);
  const render = async (backgroundColor?: string) => {
    const style = {
      width: 200,
      height: 100,
      ...entry.style,
      ...(backgroundColor && { backgroundColor }),
    };
    root.render(
      h(entry.type ?? View, { ...entry.props, style }, ...ids.map((id) => h(Child, { id }))),
    );
    await root.whenCommitted();
  };
  const nodes = () => ids.map((id) => [...scene.nodes.values()].find((n) => n.fields.id === id));
  const painted = () =>
    [...scene.nodes.values()].some(
      (n) => n.type === "rectangle" && n.fields.color === "0x112233FF",
    );
  try {
    await render();
    const before = nodes();
    expect(painted()).toBe(false);
    await render("#112233");
    expect(painted()).toBe(true);
    // The background is drawn behind the children.
    const parent = before[0]!.parent!;
    expect(parent.children[0].type).toBe("rectangle");
    if (entry.effects === false) {
      expect(parent.children[0].fields.color).toBe("0x112233FF");
      expect(nodes()[0]).toBe(before[0]);
    }
    await render();
    expect(painted()).toBe(false);
    expect(nodes()).toEqual(before);
    expect(events).toEqual(ids.map((id) => `mount ${id}`));
    if (entry.effects === false) expect(warnings.count("C03_ROUNDED_SURFACE")).toBe(1);
  } finally {
    root.unmount();
    input.dispose();
  }
});
