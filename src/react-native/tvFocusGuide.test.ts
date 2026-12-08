import { createElement, createRef, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, View } from "./primitives";
import { TVFocusGuideView, type TVFocusGuideViewHandle } from "./tvFocusGuide";
import { findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const warnings = developmentWarnings();
const text = { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 0 }) };
const tile = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) =>
  createElement(Pressable, {
    key: id,
    nativeID: id,
    style: { position: "absolute", left: x, top: y, width: 40, height: 40 },
    ...extra,
  });
const box = (x: number, y: number, width: number, height: number) => ({
  position: "absolute" as const,
  left: x,
  top: y,
  width,
  height,
});

function fixture() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 640, height: 360 } });
  const settle = async () => {
    for (let index = 0; index < 4; index++) {
      await root.whenCommitted();
      root.flush();
    }
  };
  const requests = () =>
    scene.operations
      .filter((op) => op.field === "gainFocus" && op.value === true)
      .map((op) => scene.nodes.get(op.node)?.fields.id);
  return {
    input,
    requests,
    async render(children: ReactNode) {
      root.render(createElement(View, { style: { width: 640, height: 360 } }, children));
      await settle();
    },
    async focus(id: string) {
      input.observeFocus(id, true);
      await settle();
      scene.operations.length = 0;
    },
    /** The IDs a key asked the device to focus. */
    press(key: "up" | "down" | "left" | "right") {
      scene.operations.length = 0;
      const handled = input.dispatch({ key, phase: "down" });
      input.dispatch({ key, phase: "up" });
      return { handled, requested: requests() };
    },
    close() {
      root.unmount();
      input.dispose();
      expect(scene.nodes.size).toBe(1);
    },
  };
}

it("sends focus entering an empty guide to its destination", async () => {
  const f = fixture(),
    target = createRef<NativeViewHandle>();
  try {
    await f.render([
      tile("origin", 20, 20),
      createElement(TVFocusGuideView, {
        key: "guide",
        destinations: [target],
        style: box(100, 0, 60, 360),
      }),
      tile("near", 200, 20),
      tile("target", 400, 300, { ref: target }),
    ]);
    await f.focus("origin");
    expect(f.press("right")).toEqual({ handled: true, requested: ["target"] });
  } finally {
    f.close();
  }
});

it("takes destinations as the numbers findNodeHandle gives, as react-native-tvos does, and skips anything else", async () => {
  const f = fixture(),
    target = createRef<NativeViewHandle>();
  let handle: number | null = null;
  try {
    const draw = () =>
      f.render([
        tile("origin", 20, 20),
        createElement(TVFocusGuideView, {
          key: "guide",
          // A number, an unmounted tag, a string and nothing.
          destinations: [handle, 999_999, "x" as never, null],
          style: box(100, 0, 60, 360),
        }),
        tile("near", 200, 20),
        tile("target", 400, 300, { ref: target }),
      ]);
    await draw();
    handle = findNodeHandle(target.current);
    expect(typeof handle).toBe("number");
    await draw();
    await f.focus("origin");
    expect(f.press("right")).toEqual({ handled: true, requested: ["target"] });
  } finally {
    f.close();
  }
});

it("returns focus to the child that last had it with autoFocus after a rejecting capture observer", async () => {
  const f = fixture();
  const focused: string[] = [];
  try {
    await f.render([
      tile("header", 20, 20),
      createElement(
        TVFocusGuideView,
        {
          key: "row",
          autoFocus: true,
          style: box(0, 100, 640, 60),
          onFocusCapture: async (event) => {
            focused.push(event.target.nativeID);
            throw new Error("focus guide observer unavailable");
          },
        },
        tile("first", 20, 10),
        tile("second", 100, 10),
        tile("third", 180, 10),
      ),
    ]);
    // Without a remembered child, focus enters at the nearest one.
    await f.focus("header");
    expect(f.press("down").requested).toEqual(["first"]);
    await f.focus("third");
    await f.focus("header");
    expect(f.press("down").requested).toEqual(["third"]);
    expect(focused).toEqual(["third"]);
    expect(warnings.count("C07_FOCUS_CALLBACK")).toBe(1);
  } finally {
    f.close();
  }
});

it("keeps focus inside a guide in a trapped direction only", async () => {
  const f = fixture();
  try {
    await f.render([
      createElement(
        TVFocusGuideView,
        { key: "menu", trapFocusRight: true, style: box(0, 0, 100, 360) },
        tile("a", 20, 20),
        tile("b", 20, 100),
      ),
      tile("content", 300, 20),
    ]);
    await f.focus("a");
    expect(f.press("right")).toEqual({ handled: true, requested: [] });
    expect(f.press("down").requested).toEqual(["b"]);
  } finally {
    f.close();
  }
});

it("catches moves only with somewhere to send them, including destinations set through the ref", async () => {
  const f = fixture(),
    guide = createRef<TVFocusGuideViewHandle>(),
    later = createRef<NativeViewHandle>(),
    linked = createRef<NativeViewHandle>();
  try {
    await f.render([
      tile("origin", 20, 20),
      createElement(TVFocusGuideView, { key: "guide", ref: guide, style: box(100, 0, 60, 360) }),
      tile("later", 400, 300, { ref: later }),
      tile("linked", 400, 20, { ref: linked }),
    ]);
    // A guide with nowhere to send focus does not catch the move.
    await f.focus("origin");
    expect(f.press("right").requested).toEqual(["linked"]);
    await f.focus("linked");
    guide.current!.setDestinations([later.current]);
    await f.focus("origin");
    expect(f.press("right").requested).toEqual(["later"]);
  } finally {
    f.close();
  }
});

it("removes a disabled guide and its descendants from directional navigation, then restores them", async () => {
  const f = fixture(),
    target = createRef<NativeViewHandle>();
  const draw = (enabled: boolean) =>
    f.render([
      tile("origin", 20, 20),
      createElement(
        TVFocusGuideView,
        { key: "guide", enabled, destinations: [target], style: box(100, 0, 60, 360) },
        tile("child", 0, 20),
      ),
      tile("near", 200, 20),
      tile("target", 400, 300, { ref: target }),
    ]);
  try {
    await draw(false);
    await f.focus("origin");
    expect(f.press("right").requested).toEqual(["near"]);
    await f.focus("near");
    await draw(true);
    await f.focus("origin");
    expect(f.press("right").requested).toEqual(["target"]);
  } finally {
    f.close();
  }
});

it("uses the outer guide on entry and keeps the inner guide's destination within its trap", async () => {
  const f = fixture(),
    outerTarget = createRef<NativeViewHandle>(),
    innerTarget = createRef<NativeViewHandle>();
  try {
    await f.render([
      tile("origin", 20, 20),
      createElement(
        TVFocusGuideView,
        { key: "outer", destinations: [outerTarget], style: box(100, 0, 250, 200) },
        tile("outer-target", 10, 20, { ref: outerTarget }),
        createElement(
          TVFocusGuideView,
          {
            destinations: [innerTarget],
            trapFocusRight: true,
            style: box(90, 0, 120, 180),
          },
          tile("inner-near", 0, 20),
          tile("inner-target", 0, 100, { ref: innerTarget }),
        ),
      ),
      tile("outside", 400, 100),
    ]);
    await f.focus("origin");
    expect(f.press("right")).toEqual({ handled: true, requested: ["outer-target"] });
    await f.focus("outer-target");
    expect(f.press("right")).toEqual({ handled: true, requested: ["inner-target"] });
    await f.focus("inner-target");
    expect(f.press("right")).toEqual({ handled: true, requested: [] });
    expect(f.press("up")).toEqual({ handled: true, requested: ["inner-near"] });
  } finally {
    f.close();
  }
});

it.each(["hidden", "unmounted"] as const)(
  "recovers from a %s destination and enters the guide through its next usable target",
  async (state) => {
    const f = fixture(),
      primary = createRef<NativeViewHandle>(),
      fallback = createRef<NativeViewHandle>();
    let primaryTag: number | null = null;
    const draw = (mode: "shown" | "hidden" | "unmounted", backup = true) =>
      f.render([
        tile("origin", 20, 20),
        createElement(TVFocusGuideView, {
          key: "guide",
          destinations: [primaryTag ?? primary, fallback],
          style: box(100, 0, 60, 60),
        }),
        tile("near", 190, 20),
        mode !== "unmounted" &&
          createElement(
            View,
            {
              key: "target-parent",
              style: [box(300, 150, 100, 80), mode === "hidden" && { display: "none" }],
            },
            tile("primary", 0, 0, { ref: primary }),
          ),
        backup && tile("fallback", 500, 150, { ref: fallback }),
      ]);
    try {
      await draw("shown");
      primaryTag = findNodeHandle(primary.current);
      expect(typeof primaryTag).toBe("number");
      await draw("shown");
      await f.focus("origin");
      expect(f.press("right")).toEqual({ handled: true, requested: ["primary"] });
      await f.focus("primary");
      await draw(state);
      await vi.waitFor(() => expect(f.requests()).toEqual(["origin"]));
      await f.focus("origin");
      expect(f.press("right")).toEqual({ handled: true, requested: ["fallback"] });
      await f.focus("origin");
      await draw(state, false);
      expect(f.press("right")).toEqual({ handled: true, requested: ["near"] });
    } finally {
      f.close();
    }
  },
);
