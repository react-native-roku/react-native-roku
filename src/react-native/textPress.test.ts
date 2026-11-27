import { createElement as h, createRef, StrictMode, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Text, View } from "./primitives";

const metrics = () => ({ lineHeight: 20, width: (value: string) => value.length * 7 });
function fixture(strictMode = false) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    input,
    strictMode,
    text: { prepare() {}, metrics, fontAsset: () => "fixture:/font.ttf" },
  });
  let owner!: NativeHostContextValue;
  function Probe() {
    owner = useNativeHost();
    return null;
  }
  return {
    scene,
    input,
    root,
    host: () => owner,
    node: (id: string) => [...scene.nodes.values()].find((node) => node.fields.id === id),
    async render(element: ReactNode) {
      const tree = [h(Probe, { key: "probe" }), h(View, { key: "screen" }, element)];
      root.render(strictMode ? h(StrictMode, null, tree) : tree);
      await root.whenCommitted();
    },
    select() {
      input.dispatch({ key: "select", phase: "down" });
      input.dispatch({ key: "select", phase: "up" });
    },
    dispose() {
      root.unmount();
      input.dispose();
      expect(scene.nodes.size).toBe(1);
      expect(scene.listenerCount).toBe(0);
      expect(input.targetCount).toBe(0);
    },
  };
}

it.each([false, true])(
  "focuses a top-level pressable Text and activates it on Select with StrictMode %s",
  async (strictMode) => {
    const f = fixture(strictMode),
      ref = createRef<NativeViewHandle>(),
      events: string[] = [];
    const link = (revision: number) =>
      h(
        Text,
        {
          ref,
          nativeID: "link",
          onFocus: () => events.push("focus"),
          onBlur: () => events.push("blur"),
          onPressIn: (event) =>
            events.push(`in:${event.nativeEvent.target === findNodeHandle(ref.current)}`),
          onPressOut: () => events.push("out"),
          onPress: () => events.push(`press${revision}`),
        },
        "Terms of service",
      );
    try {
      await f.render(link(1));
      const node = f.node("link")!;
      expect(node.type).toBe("label");
      expect(node.fields).toMatchObject({ text: "Terms of service", focusable: true });
      expect(f.input.targetCount).toBe(1);
      f.select();
      expect(events).toEqual([]);
      f.scene.emit(node, "focusedChild", "link");
      expect(f.input.focusedID).toBe("link");
      await f.render(link(2));
      f.select();
      expect(events).toEqual(["focus", "in:true", "out", "press2"]);
      f.input.observeFocus("link", false);
      expect(events.at(-1)).toBe("blur");
    } finally {
      f.dispose();
    }
  },
);

it("gives enabled pressable Text the link role and needs onPress or onLongPress", async () => {
  const f = fixture();
  try {
    await f.render([
      h(Text, { key: "a", nativeID: "link", onPress() {} }, "Link"),
      h(Text, { key: "b", nativeID: "button", role: "button", onLongPress() {} }, "Button"),
      h(Text, { key: "c", nativeID: "plain", onPressIn() {}, onPressOut() {} }, "Plain"),
    ]);
    expect(f.host().placement("link")?.accessibility?.role).toBe("link");
    expect(f.host().placement("button")?.accessibility?.role).toBe("button");
    expect(f.node("button")!.fields.focusable).toBe(true);
    // onPressIn and onPressOut alone do not make text pressable, as in React Native.
    expect(f.host().placement("plain")?.accessibility?.role).toBeUndefined();
    expect(f.node("plain")!.fields.focusable).toBeUndefined();
    expect(f.input.targetCount).toBe(2);
  } finally {
    f.dispose();
  }
});

it("keeps a disabled pressable Text out of focus and reports it as disabled", async () => {
  const f = fixture(),
    press = vi.fn();
  try {
    await f.render(h(Text, { nativeID: "link", disabled: true, onPress: press }, "Unavailable"));
    expect(f.node("link")!.fields.focusable).toBe(false);
    expect(f.host().placement("link")?.accessibility?.state.disabled).toBe(true);
    expect(f.host().placement("link")?.accessibility?.role).toBeUndefined();
    f.input.observeFocus("link", true);
    f.select();
    expect(press).not.toHaveBeenCalled();
    await f.render(h(Text, { nativeID: "link", onPress: press }, "Available"));
    expect(f.node("link")!.fields.focusable).toBe(true);
    f.input.observeFocus("link", true);
    f.select();
    expect(press).toHaveBeenCalledTimes(1);
  } finally {
    f.dispose();
  }
});

it("releases the input target and focusability when the press handler is removed", async () => {
  const f = fixture(),
    ref = createRef<NativeViewHandle>();
  try {
    await f.render(h(Text, { ref, nativeID: "link", onPress() {} }, "Pressable"));
    const handle = ref.current;
    expect(f.input.targetCount).toBe(1);
    await f.render(h(Text, { ref, nativeID: "link" }, "Plain"));
    expect(f.input.targetCount).toBe(0);
    expect(f.node("link")!.fields.focusable).toBeUndefined();
    expect(f.node("link")!.fields.text).toBe("Plain");
    // The ref keeps its handle; only the native text node is replaced.
    expect(ref.current).toBe(handle);
  } finally {
    f.dispose();
  }
});

it("activates a pressable Text that contains nested styled text", async () => {
  const f = fixture(),
    press = vi.fn();
  try {
    await f.render(
      h(
        Text,
        { nativeID: "paragraph", style: { width: 400 }, onPress: press },
        "Read the ",
        h(Text, { style: { fontWeight: "bold" } }, "full terms"),
        " before continuing.",
      ),
    );
    expect(f.node("paragraph")!.fields.focusable).toBe(true);
    f.input.observeFocus("paragraph", true);
    f.select();
    expect(press).toHaveBeenCalledTimes(1);
  } finally {
    f.dispose();
  }
});

it("rejects onPress on nested Text with a plain explanation", async () => {
  const f = fixture();
  try {
    await expect(
      f.render(h(Text, null, "Read the ", h(Text, { onPress() {} }, "terms"), ".")),
    ).rejects.toThrow("onPress on nested Text is not supported on Roku");
  } finally {
    try {
      f.root.unmount();
    } catch {
      // The failed render is reported again during retirement.
    }
    f.input.dispose();
  }
});
