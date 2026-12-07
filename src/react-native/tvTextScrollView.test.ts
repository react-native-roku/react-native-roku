import { createElement, createRef } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";
import type { ScrollEvent, ScrollViewHandle } from "./scrollView";
import { TVTextScrollView } from "./tvTextScrollView";

const warnings = developmentWarnings();
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

async function fixture(props: Record<string, unknown> = {}, content = 400, contentWidth = 200) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    root = createNativeRoot(scene, { input, text, viewport: { width: 640, height: 360 } }),
    offsets: number[] = [],
    ref = createRef<ScrollViewHandle>();
  const settle = async () => {
    for (let index = 0; index < 6; index++) {
      await root.whenCommitted();
      root.flush();
    }
  };
  const render = async (height: number) => {
    root.render(
      createElement(
        View,
        { style: { width: 640, height: 360 } },
        createElement(Pressable, { nativeID: "above", style: { width: 100, height: 20 } }),
        createElement(
          TVTextScrollView,
          {
            nativeID: "reader",
            style: { width: 200, height: 100 },
            ref,
            onScroll: (event: { nativeEvent: { contentOffset: { y: number; x: number } } }) =>
              offsets.push(event.nativeEvent.contentOffset.y),
            ...props,
          },
          createElement(
            View,
            { style: { width: contentWidth, height, flexShrink: 0 } },
            createElement(Text, {}, "long text"),
          ),
        ),
        createElement(Pressable, { nativeID: "below", style: { width: 100, height: 20 } }),
      ),
    );
    await settle();
  };
  await render(content);
  return {
    scene,
    input,
    offsets,
    ref,
    render,
    settle,
    async focus(id: string) {
      input.observeFocus(id, true);
      await settle();
    },
    /** The IDs the key asked the device to focus; empty when the scroller kept the key. */
    async press(key: "up" | "down" | "left" | "right") {
      scene.operations.length = 0;
      input.dispatch({ key, phase: "down" });
      input.dispatch({ key, phase: "up" });
      await settle();
      // The page scroll is animated by the ScrollView.
      await new Promise((resolve) => setTimeout(resolve, 300));
      await settle();
      return scene.operations
        .filter((op) => op.field === "gainFocus" && op.value === true)
        .map((op) => scene.nodes.get(op.node)!.fields.id);
    },
    last: () => offsets.at(-1) ?? 0,
    close() {
      root.unmount();
      input.dispose();
    },
  };
}

it("scrolls half a page per Down while it has focus and leaves the key at the end", async () => {
  const f = await fixture();
  try {
    await f.focus("reader");
    expect(await f.press("down")).toEqual([]);
    expect(f.last()).toBe(50);
    expect(await f.press("down")).toEqual([]);
    expect(f.last()).toBe(100);
    for (let index = 0; index < 4; index++) await f.press("down");
    expect(f.last()).toBe(300);
    // Nothing is left to scroll: the key goes to focus, which moves on.
    expect(await f.press("down")).toEqual(["below"]);
    expect(f.last()).toBe(300);
    expect(await f.press("up")).toEqual([]);
    expect(f.last()).toBe(250);
  } finally {
    f.close();
  }
});

it("leaves Up at the start to the focus engine, and ignores Left and Right", async () => {
  const f = await fixture();
  try {
    await f.focus("reader");
    expect(await f.press("up")).toEqual(["above"]);
    expect(f.last()).toBe(0);
    await f.press("down");
    const scrolled = f.last();
    await f.press("left");
    await f.press("right");
    expect(f.last()).toBe(scrolled);
  } finally {
    f.close();
  }
});

it("does not scroll or consume keys while another view has focus", async () => {
  const f = await fixture();
  try {
    await f.focus("above");
    // Focus on "above" moves on to the scroller, which is not scrolled by that key.
    expect(await f.press("down")).toEqual(["reader"]);
    expect(f.last()).toBe(0);
    await f.focus("reader");
    await f.press("down");
    expect(f.last()).toBe(50);
    await f.focus("below");
    const before = f.last();
    await f.press("down");
    expect(f.last()).toBe(before);
  } finally {
    f.close();
  }
});

it("uses pageSize, calls onFocus and onBlur, and keeps scrollTo working", async () => {
  const onFocus = vi.fn(),
    onBlur = vi.fn();
  const f = await fixture({ pageSize: 80, onFocus, onBlur });
  try {
    await f.focus("reader");
    expect(onFocus).toHaveBeenCalledTimes(1);
    const tag = onFocus.mock.calls[0][0].tag;
    expect(typeof tag).toBe("number");
    expect(onFocus).toHaveBeenCalledWith({
      eventType: "focus",
      tag,
      target: tag,
      eventKeyAction: -1,
    });
    await f.press("down");
    expect(f.last()).toBe(80);
    f.ref.current?.scrollTo({ y: 200, animated: false });
    await f.settle();
    expect(f.last()).toBe(200);
    await f.press("down");
    expect(f.last()).toBe(280);
    await f.focus("below");
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledWith({
      eventType: "blur",
      tag,
      target: tag,
      eventKeyAction: -1,
    });
  } finally {
    f.close();
  }
});

it("does not consume keys when scrolling is disabled or the content fits", async () => {
  const disabled = await fixture({ scrollEnabled: false });
  try {
    await disabled.focus("reader");
    expect(await disabled.press("down")).toEqual(["below"]);
    expect(disabled.last()).toBe(0);
  } finally {
    disabled.close();
  }
  const short = await fixture({}, 60);
  try {
    await short.focus("reader");
    expect(await short.press("down")).toEqual(["below"]);
  } finally {
    short.close();
  }
});

it("scrolls horizontally with Left and Right when horizontal, and Down is not its axis", async () => {
  const scrolls: number[] = [];
  const f = await fixture(
    {
      horizontal: true,
      onScroll: (event: { nativeEvent: { contentOffset: { x: number } } }) =>
        scrolls.push(event.nativeEvent.contentOffset.x),
    },
    50,
    400,
  );
  try {
    await f.focus("reader");
    expect(await f.press("right")).toEqual([]);
    expect(scrolls.at(-1)).toBe(100);
    expect(await f.press("right")).toEqual([]);
    expect(scrolls.at(-1)).toBe(200);
    expect(await f.press("right")).toEqual([]);
    expect(scrolls.at(-1)).toBe(200);
    expect(await f.press("left")).toEqual([]);
    expect(scrolls.at(-1)).toBe(100);
    expect(await f.press("down")).toEqual(["below"]);
  } finally {
    f.close();
  }
});

it("keeps real paging and offset observations when wrapper callbacks reject", async () => {
  const failure = new Error("reader observer unavailable");
  const offsets: number[] = [];
  const focus: string[] = [];
  const f = await fixture({
    onFocus: async (event: { eventType: string }) => {
      focus.push(event.eventType);
      throw failure;
    },
    onBlur: async (event: { eventType: string }) => {
      focus.push(event.eventType);
      throw failure;
    },
    onScroll: async ({ nativeEvent }: ScrollEvent) => {
      offsets.push(nativeEvent.contentOffset.y);
      if (offsets.length === 1) throw failure;
    },
  });
  try {
    await f.focus("reader");
    expect(await f.press("down")).toEqual([]);
    expect(offsets.at(-1)).toBe(50);
    f.ref.current?.scrollTo({ y: 125, animated: false });
    await f.settle();
    expect(offsets.at(-1)).toBe(125);
    await f.focus("below");
    expect(focus).toEqual(["focus", "blur"]);
    expect(warnings.count("C07_FOCUS_CALLBACK")).toBe(1);
    expect(warnings.count("C05_SCROLL_CALLBACK")).toBe(1);
  } finally {
    f.close();
  }
});

it("pages newly overflowing content before any offset has changed", async () => {
  const f = await fixture({}, 60);
  try {
    await f.focus("reader");
    expect(await f.press("down")).toEqual(["below"]);
    await f.focus("reader");
    await f.render(400);
    expect(await f.press("down")).toEqual([]);
    expect(f.last()).toBe(50);
  } finally {
    f.close();
  }
});
