import { createElement, createRef } from "react";
import { expect, it, vi } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { View, Pressable } from "./primitives";
import { NativeInput } from "./NativeInput";
import type { NativeViewHandle } from "./nativeViewHandle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
it("reflows siblings for an imperative spacer and yields to a later declarative size", async () => {
  const scene = new RecordingSceneGraph(),
    ref = createRef<NativeViewHandle>();
  const root = createNativeRoot(scene, {
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: () => 10 }),
    },
    viewport: { width: 800, height: 600 },
  });
  const render = (height: number) =>
    root.render(
      createElement(
        View,
        {},
        createElement(View, { ref, nativeID: "spacer", style: { height } }),
        createElement(View, {
          nativeID: "next",
          style: { width: 20, height: 20 },
        }),
      ),
    );
  try {
    render(10);
    await root.whenCommitted();
    ref.current!.setNativeProps({ style: { height: 40 } });
    await root.whenCommitted();
    expect(
      [...scene.nodes.values()].find((node) => node.fields.id === "next")?.fields.translation,
    ).toEqual([0, 40]);
    render(15);
    await root.whenCommitted();
    expect(
      [...scene.nodes.values()].find((node) => node.fields.id === "next")?.fields.translation,
    ).toEqual([0, 15]);
  } finally {
    root.unmount();
  }
  expect(scene.nodes.size).toBe(1);
});

it("retains TV activation when opacity and touch/accessibility presentation change imperatively", async () => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    ref = createRef<NativeViewHandle>(),
    pressed = vi.fn();
  const root = createNativeRoot(scene, {
    input,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: () => 10 }),
    },
    viewport: { width: 800, height: 600 },
  });
  try {
    root.render(
      createElement(
        View,
        { ref },
        createElement(Pressable, { nativeID: "action", onPress: pressed }, ""),
      ),
    );
    await root.whenCommitted();
    const button = [...scene.nodes.values()].find((node) => node.fields.id === "action")!;
    const select = () => {
      input.dispatch({ key: "select", phase: "down" });
      input.dispatch({ key: "select", phase: "up" });
    };
    scene.emit(button, "focusedChild", "action");
    select();
    expect(pressed).toHaveBeenCalledTimes(1);
    ref.current!.setNativeProps({
      pointerEvents: "none",
      accessibilityElementsHidden: true,
      style: { opacity: 0 },
    });
    await root.whenCommitted();
    select();
    expect(pressed).toHaveBeenCalledTimes(2);
    ref.current!.setNativeProps({
      pointerEvents: "auto",
      accessibilityElementsHidden: false,
      style: { opacity: 1 },
    });
    await root.whenCommitted();
    scene.emit(button, "focusedChild", "action");
    select();
    expect(pressed).toHaveBeenCalledTimes(3);
  } finally {
    root.unmount();
    input.dispose();
  }
  expect(scene.nodes.size).toBe(1);
  expect(scene.listenerCount).toBe(0);
});

it("keeps physical padding when an authored logical padding is auto", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 240, height: 140 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  try {
    root.render(
      createElement(
        View,
        { style: { width: 200, height: 120, paddingHorizontal: 12, paddingInline: "auto" } },
        createElement(View, { nativeID: "logical-auto-box", style: { flex: 1 } }),
      ),
    );
    await root.whenCommitted();
    const child = [...scene.nodes.values()].find((node) => node.fields.id === "logical-auto-box");
    expect(child?.fields.translation).toEqual([12, 0]);
  } finally {
    root.unmount();
  }
});

it("applies logical margin and padding shorthands and keeps physical side precedence", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 240, height: 140 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  const render = async (frame: Record<string, number>, child: Record<string, number>) => {
    root.render(
      createElement(
        View,
        { style: { width: 200, height: 120, ...frame } },
        createElement(View, {
          nativeID: "logical-box",
          style: { flex: 1, backgroundColor: "#102030", ...child },
        }),
      ),
    );
    await root.whenCommitted();
    const group = [...scene.nodes.values()].find((node) => node.fields.id === "logical-box")!;
    const rect = group.children.find((node) => node.type === "rectangle");
    return {
      translation: group.fields.translation,
      size: [rect?.fields.width, rect?.fields.height],
    };
  };
  try {
    expect(
      await render({ paddingInline: 10, paddingBlock: 12 }, { marginInline: 3, marginBlock: 4 }),
    ).toEqual({ translation: [13, 16], size: [174, 88] });
    expect(
      await render(
        {
          paddingHorizontal: 2,
          paddingInline: 12,
          paddingInlineStart: 18,
          paddingInlineEnd: 19,
          paddingVertical: 2,
          paddingBlock: 7,
          paddingBlockStart: 9,
          paddingBlockEnd: 13,
          paddingTop: 11,
        },
        {
          marginStart: 1,
          marginInlineStart: 5,
          marginInlineEnd: 7,
          marginBlockStart: 6,
          marginBlockEnd: 9,
          marginTop: 8,
        },
      ),
    ).toEqual({ translation: [23, 19], size: [151, 79] });
    expect(await render({ paddingHorizontal: 2 }, { marginLeft: 3 })).toEqual({
      translation: [5, 0],
      size: [193, 120],
    });
  } finally {
    root.unmount();
  }
});

it("lays out string aspect ratios and clears the ratio on auto", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 320, height: 240 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  const render = async (aspectRatio: string | number) => {
    root.render(
      createElement(
        View,
        null,
        createElement(View, { nativeID: "ratio-view", style: { width: 160, aspectRatio } }),
        createElement(View, { nativeID: "next-view", style: { height: 20 } }),
      ),
    );
    await root.whenCommitted();
    return [...scene.nodes.values()].find((node) => node.fields.id === "next-view")?.fields
      .translation;
  };
  try {
    expect(await render(2)).toEqual([0, 80]);
    expect(await render("16 / 9")).toEqual([0, 90]);
    expect(await render("4")).toEqual([0, 40]);
    expect(await render("auto")).toEqual([0, 0]);
  } finally {
    root.unmount();
  }
});

it("moves a view through setNativeProps and yields when React changes the transform", async () => {
  const scene = new RecordingSceneGraph(),
    ref = createRef<NativeViewHandle>();
  const root = createNativeRoot(scene, {
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
    viewport: { width: 800, height: 600 },
  });
  const render = (translateX: number) =>
    root.render(
      createElement(View, {
        ref,
        nativeID: "box",
        style: { width: 120, height: 120, transform: [{ translateX }], opacity: 1 },
      }),
    );
  const box = () => [...scene.nodes.values()].find((n) => n.fields.id === "box")!.fields;
  try {
    render(0);
    await root.whenCommitted();
    ref.current!.setNativeProps({ style: { transform: [{ translateX: 180 }] } });
    await root.whenCommitted();
    expect(box().translation).toEqual([180, 0]);
    ref.current!.setNativeProps({ style: { transform: [{ translateX: 360 }], opacity: 0.5 } });
    await root.whenCommitted();
    expect(box().translation).toEqual([360, 0]);
    expect(box().opacity).toBe(0.5);
    render(0);
    await root.whenCommitted();
    expect(box().translation).toEqual([360, 0]);
    render(30);
    await root.whenCommitted();
    expect(box().translation).toEqual([30, 0]);
    expect(box().opacity).toBe(0.5);
  } finally {
    root.unmount();
  }
});
