import { createElement, createRef } from "react";
import { describe, expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { KeyboardAvoidingView } from "./keyboardAvoidingView";
import { StatusBar } from "./statusBar";
import { Text, View } from "./primitives";
import type { NativeViewHandle } from "./nativeViewHandle";
import { I18nManager, LogBox, TVEventControl, TVMenuControl, Vibration } from "./systemModules";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

const warnings = developmentWarnings();

describe("StatusBar", () => {
  it("renders nothing and accepts every upstream prop", async () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, { text, viewport: { width: 800, height: 600 } });
    try {
      root.render(
        createElement(
          View,
          {},
          createElement(StatusBar, {
            barStyle: "light-content",
            hidden: true,
            animated: true,
            backgroundColor: "#000",
            translucent: true,
            networkActivityIndicatorVisible: false,
            showHideTransition: "fade",
          }),
        ),
      );
      await root.whenCommitted();
      const group = scene.root.children[0];
      expect(group.children).toEqual([]);
      expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    } finally {
      root.unmount();
    }
    expect(scene.nodes.size).toBe(1);
  });

  it("has inert statics and returns stack entries", () => {
    expect(StatusBar.currentHeight).toBeUndefined();
    expect(() => {
      StatusBar.setHidden(true, "slide");
      StatusBar.setBarStyle("dark-content", true);
      StatusBar.setBackgroundColor("red", false);
      StatusBar.setTranslucent(true);
      StatusBar.setNetworkActivityIndicatorVisible(true);
    }).not.toThrow();
    const entry = StatusBar.pushStackEntry({ hidden: true });
    expect(entry).toEqual({ hidden: true });
    const next = StatusBar.replaceStackEntry(entry, { barStyle: "default" });
    expect(next).toEqual({ barStyle: "default" });
    expect(StatusBar.popStackEntry(next)).toBeUndefined();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    expect(warnings.all()[0]).toContain("StatusBar has no effect");
  });
});

describe("KeyboardAvoidingView", () => {
  it("renders its children in a View and ignores keyboard props", async () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, { text, viewport: { width: 800, height: 600 } }),
      ref = createRef<NativeViewHandle>();
    try {
      root.render(
        createElement(
          KeyboardAvoidingView,
          {
            ref,
            nativeID: "avoider",
            behavior: "padding",
            keyboardVerticalOffset: 40,
            enabled: false,
            contentContainerStyle: { padding: 4 },
            style: { width: 100, height: 50 },
          },
          createElement(Text, {}, "inside"),
        ),
      );
      await root.whenCommitted();
      const group = scene.root.children[0];
      expect(group.type).toBe("group");
      expect(group.fields.id).toBe("avoider");
      expect(group.children.some((child) => child.fields.text === "inside")).toBe(true);
      expect(ref.current).toBeTruthy();
    } finally {
      root.unmount();
    }
    expect(scene.nodes.size).toBe(1);
  });
});

describe("accepted no-op system modules", () => {
  it("accepts every TV remote control call", () => {
    for (const control of [TVEventControl, TVMenuControl])
      for (const method of Object.values(control)) expect(method()).toBeUndefined();
    expect(Object.keys(TVEventControl)).toEqual([
      "enableTVMenuKey",
      "disableTVMenuKey",
      "enableTVPanGesture",
      "disableTVPanGesture",
      "enableGestureHandlersCancelTouches",
      "disableGestureHandlersCancelTouches",
    ]);
    expect(Object.keys(TVMenuControl)).toEqual(["enableTVMenuKey", "disableTVMenuKey"]);
  });

  it("accepts LogBox calls made at module scope", () => {
    expect(() => {
      LogBox.ignoreLogs(["Warning:", /deprecated/]);
      LogBox.ignoreAllLogs();
      LogBox.ignoreAllLogs(true);
      LogBox.install();
      LogBox.uninstall();
    }).not.toThrow();
  });

  it("reports a left-to-right layout and ignores RTL requests", () => {
    I18nManager.allowRTL(true);
    I18nManager.forceRTL(true);
    I18nManager.swapLeftAndRightInRTL(false);
    expect(I18nManager.isRTL).toBe(false);
    expect(I18nManager.doLeftAndRightSwapInRTL).toBe(true);
    expect(I18nManager.getConstants()).toEqual({ isRTL: false, doLeftAndRightSwapInRTL: true });
  });

  it("vibrates nothing and warns once when vibration is requested", () => {
    expect(Vibration.cancel()).toBeUndefined();
    expect(warnings.count("C32_PLATFORM_API")).toBe(0);
    expect(Vibration.vibrate()).toBeUndefined();
    expect(Vibration.vibrate([0, 100, 200], true)).toBeUndefined();
    expect(Vibration.cancel()).toBeUndefined();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    expect(warnings.all()[0]).toContain("Vibration.vibrate does nothing");
  });
});
