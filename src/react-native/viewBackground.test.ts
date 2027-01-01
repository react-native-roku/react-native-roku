import { createElement as h, Fragment, useEffect } from "react";
import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, View } from "./primitives";

const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) };
const warnings = developmentWarnings();

it.each([
  { name: "View", type: View },
  { name: "observed View", type: View, props: { onPressIn() {} } },
  { name: "Pressable", type: Pressable },
])("keeps $name content mounted as border widths change", async (entry) => {
  const input = new NativeInput();
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 640, height: 360 } });
  const Child = () => h(View, { nativeID: "inner", style: { width: 8, height: 8 } });
  const render = async (borderWidth: number, borderLeftWidth = borderWidth) => {
    const style = { width: 120, height: 60, borderWidth, borderLeftWidth };
    root.render(h(entry.type, { ...entry.props, style }, h(Child)));
    await root.whenCommitted();
    return [...scene.nodes.values()].find((node) => node.fields.id === "inner");
  };
  try {
    const child = await render(0);
    expect(child).toBeDefined();
    expect(await render(3)).toBe(child);
    expect(child?.fields.translation).toEqual([3, 3]);
    expect(await render(3, -1)).toBe(child);
    expect(child?.fields.translation).toEqual([0, 3]);
    expect(await render(0)).toBe(child);
    expect(warnings.count("C03_BORDER")).toBe(1);
  } finally {
    root.unmount();
    input.dispose();
  }
});

it.each([
  { name: "View", type: View },
  { name: "observed View", type: View, props: { onPressIn() {} } },
  { name: "Pressable", type: Pressable },
])("keeps $name children and draws decorations behind them as styles appear", async (entry) => {
  const input = new NativeInput();
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    input,
    text,
    viewport: { width: 640, height: 360 },
    graphics: { effects: true },
  });
  const events: string[] = [];
  function Child({ id }: { id: string }) {
    useEffect(() => {
      events.push("mount " + id);
      return () => void events.push("unmount " + id);
    }, [id]);
    return h(View, { nativeID: id, style: { width: 8, height: 8 } });
  }
  try {
    for (const content of [
      h(Child, { id: "one" }),
      h(Fragment, null, h(Child, { id: "one" })),
      [h(Child, { id: "one", key: "a" }), h(Child, { id: "two", key: "b" })],
    ]) {
      const render = async (style: object) => {
        root.render(
          h(entry.type, { ...entry.props, style: { width: 120, height: 60, ...style } }, content),
        );
        await root.whenCommitted();
        return [...scene.nodes.values()].find((node) => node.fields.id === "one")!;
      };
      const first = await render({});
      expect(first).toBeDefined();
      events.length = 0;
      for (const style of [
        { borderWidth: 3 },
        {},
        { borderRadius: 8 },
        { borderRadius: 8, borderWidth: 2 },
        {},
      ]) {
        const child = await render(style);
        expect(child).toBe(first);
        expect(events).toEqual([]);
        if (style.borderWidth || style.borderRadius) {
          expect(child.parent!.children[0].type).toBe("rectangle");
          expect(child.parent!.children.indexOf(child)).toBeGreaterThan(0);
        }
      }
      root.render(null);
      await root.whenCommitted();
    }
  } finally {
    root.unmount();
    input.dispose();
  }
});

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
