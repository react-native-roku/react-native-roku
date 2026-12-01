import { createElement as h, Fragment } from "react";
import { expect, it, vi } from "vitest";
import { Modal } from "./modal";
import { createNativeRoot } from "./createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { NativeInput } from "./NativeInput";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Pressable } from "./primitives";

it("preserves modal presentation ownership while forwarding layout, focus, pointer, backdrop and style to the portal", async () => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 400, height: 250 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 18, width: () => 8 }) },
  });
  let host!: NativeHostContextValue;
  function Probe() {
    host = useNativeHost();
    return null;
  }
  const events: string[] = [],
    layout = vi.fn(),
    pressIn = vi.fn(),
    pressOut = vi.fn(),
    activate = vi.fn(),
    show = vi.fn();
  async function render(props: Record<string, unknown>) {
    root.render(
      h(
        Fragment,
        null,
        h(Probe),
        h(
          Modal,
          {
            visible: true,
            animated: true,
            hasTVPreferredFocus: true,
            nativeID: "attempt",
            testID: "dialog-marker",
            removeClippedSubviews: true,
            onFocusCapture: () => events.push("focusCapture"),
            onFocus: () => events.push("focus"),
            onBlurCapture: () => events.push("blurCapture"),
            onBlur: () => events.push("blur"),
            onLayout: layout,
            onShow: show,
            onPressIn: pressIn,
            onPressOut: pressOut,
            nextFocusUp: 1,
            nextFocusRight: 2,
            nextFocusDown: 3,
            nextFocusLeft: 4,
            ...props,
          } as Parameters<typeof Modal>[0],
          h(Pressable, { nativeID: "first", onPress: activate, style: { width: 80, height: 30 } }),
        ),
      ),
    );
    await root.whenCommitted();
    root.flush();
  }
  const modalNode = () =>
    [...scene.nodes.values()].find((n) => String(n.fields.id).startsWith("roku-modal-"))!;
  const colors = () =>
    [...scene.nodes.values()].filter((n) => n.type === "rectangle").map((n) => n.fields.color);
  try {
    await render({ style: { backgroundColor: "#123456", paddingTop: 12 }, focusable: true });
    const modal = modalNode(),
      id = String(modal.fields.id);
    expect(host.placement("attempt")).toBeUndefined();
    expect(modal.fields.focusable).toBe(true);
    expect(modal.fields.gainFocus).not.toBe(true);
    expect(host.placement(id)?.node?.props.layout?.testID).toBe("dialog-marker");
    expect(host.placement(id)?.focusTargets).toEqual({ up: 1, right: 2, down: 3, left: 4 });
    expect(host.placement("first")?.local.y).toBe(12);
    expect(layout).toHaveBeenCalledWith(
      expect.objectContaining({
        nativeEvent: expect.objectContaining({ layout: { x: 0, y: 0, width: 400, height: 250 } }),
      }),
    );
    expect(show).toHaveBeenCalledTimes(1);
    expect(colors()).toContain("0x123456FF");
    const first = [...scene.nodes.values()].find((n) => n.fields.id === "first")!;
    scene.emit(first, "focusedChild", "first");
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "up" });
    scene.emit(first, "focusedChild", "");
    expect(events).toEqual(["focusCapture", "focus", "blurCapture", "blur"]);
    expect(activate).toHaveBeenCalledOnce();
    expect(pressIn).not.toHaveBeenCalled();
    expect(pressOut).not.toHaveBeenCalled();
    await render({
      style: { backgroundColor: "#123456" },
      backdropColor: "#BB1122",
      pointerEvents: "none",
      focusable: false,
    });
    expect(colors()).toContain("0xBB1122FF");
    expect(colors()).not.toContain("0x123456FF");
    expect(host.placement(id)?.pointerEvents).toBe("none");
    expect(modalNode().fields.focusable).toBe(false);
    await render({ backdropColor: "#BB1122", transparent: true });
    expect(colors()).not.toContain("0xBB1122FF");
    expect(host.placement("first")).toBeDefined();
  } finally {
    root.unmount();
    input.dispose();
  }
});
