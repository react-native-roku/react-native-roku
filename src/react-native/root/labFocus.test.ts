import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../../testing/RecordingSceneGraph";
import { createNativeRoot } from "../createNativeRoot";
import { NativeInput } from "../NativeInput";
import { Pressable, Text, View } from "../primitives";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 24, width: (s: string) => s.length * 10 }),
};

describe("lab focus observations", () => {
  it("reads the selected accessible button and rejects ambiguous selection", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 400, height: 300 },
      text,
      labFocus: "selected-button",
    });
    const button = (id: string, selected: boolean, name: string, testID?: string) =>
      createElement(
        View,
        {
          key: id,
          nativeID: id,
          accessible: true,
          accessibilityRole: "button",
          accessibilityState: { selected },
          testID,
        },
        createElement(Text, null, name),
      );
    try {
      const observe = async (a: boolean, b: boolean) => {
        root.render(
          createElement(View, null, button("a", a, "Home", "menu.home"), button("b", b, "Search")),
        );
        await root.whenCommitted();
        const last = log.mock.calls.filter(([tag]) => tag === "RNR_LAB_FOCUS").at(-1)!;
        return JSON.parse(String(last[1])).focus;
      };
      expect(await observe(true, false)).toEqual({ id: "a", selector: "menu.home" });
      expect(await observe(false, true)).toEqual({ id: "b", selector: "Search" });
      expect(await observe(true, true)).toBeNull();
      expect(await observe(false, false)).toBeNull();
    } finally {
      root.unmount();
      log.mockRestore();
    }
  });

  it("matches observed hardware focus, including changes without an app commit", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const input = new NativeInput();
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 400, height: 300 },
      text,
      input,
      labFocus: "native",
    });
    try {
      root.render(
        createElement(
          View,
          null,
          createElement(Pressable, { nativeID: "first", accessibilityLabel: "Library" }),
          createElement(Pressable, {
            nativeID: "second",
            testID: "settings",
            accessibilityLabel: "Settings",
          }),
        ),
      );
      await root.whenCommitted();
      input.observeFocus("first", true);
      await root.whenCommitted();
      input.observeFocus("second", true);
      await root.whenCommitted();
      const observed = log.mock.calls
        .filter(([tag]) => tag === "RNR_LAB_FOCUS")
        .map(([, value]) => JSON.parse(String(value)).focus);
      expect(observed).toContainEqual({ id: "first", selector: "Library" });
      expect(observed.at(-1)).toEqual({ id: "second", selector: "settings" });
    } finally {
      root.unmount();
      log.mockRestore();
    }
  });
});
