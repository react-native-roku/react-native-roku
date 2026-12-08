import { createElement, createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { resetDevWarnings } from "../host/degrade";
import { createNativeRoot } from "../react-native/createNativeRoot";
import type { NativeViewHandle } from "../react-native/nativeViewHandle";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { requireNativeModule, requireNativeView } from "./expoModulesCore";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetDevWarnings();
});

it("paints the Expo tint, updates intensity, and keeps child text, geometry, and the native ref", async () => {
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 320, height: 180 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 8 }) },
  });
  const Blur = requireNativeView("ExpoBlur", "ExpoBlurView");
  const ref = createRef<NativeViewHandle>();
  const colors = () => [...scene.nodes.values()].map((n) => n.fields.color);
  const render = async (tint: string, intensity: number) => {
    root.render(
      createElement(
        Blur,
        { ref, nativeID: "panel", style: { width: 190, height: 70 }, tint, intensity },
        createElement(Text, null, "Overlay contents"),
      ),
    );
    await root.whenCommitted();
  };
  try {
    await render("dark", 50);
    expect(colors()).toContain("0x19191963");
    expect([...scene.nodes.values()].some((n) => n.fields.text === "Overlay contents")).toBe(true);
    expect([...scene.nodes.values()].some((n) => n.fields.id === "panel")).toBe(true);
    const view = ref.current;
    expect(view).not.toBeNull();
    const measure = vi.fn();
    view!.measureInWindow(measure);
    expect(measure).toHaveBeenCalledWith(0, 0, 190, 70);
    await render("systemChromeMaterialDark", 200);
    expect(colors()).toContain("0x000000BF");
    expect(ref.current).toBe(view);
    await render("dark", -1);
    expect(colors()).not.toContain("0x19191963");
    expect(
      warn.mock.calls.filter(([, message]) => String(message).includes("BlurView")),
    ).toHaveLength(1);
  } finally {
    root.unmount();
  }
});

it("publishes a disabled embedded update, with safe update, reload and override calls in development", async () => {
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const updates = requireNativeModule("ExpoUpdates");
  expect(updates).toMatchObject({
    isEnabled: false,
    isEmbeddedLaunch: true,
    isUsingEmbeddedAssets: true,
    updateId: undefined,
    channel: null,
    runtimeVersion: null,
    checkAutomatically: "NEVER",
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: true,
    initialContext: {
      isUpdateAvailable: false,
      isUpdatePending: false,
      isRestarting: false,
      sequenceNumber: 0,
    },
  });
  expect(await updates.checkForUpdateAsync()).toEqual({
    isAvailable: false,
    isRollBackToEmbedded: false,
    reason: "noUpdateAvailableOnServer",
  });
  expect(await updates.fetchUpdateAsync()).toEqual({ isNew: false, isRollBackToEmbedded: false });
  const event = vi.fn();
  const sub = updates.addListener("Expo.nativeUpdatesStateChangeEvent", event);
  await updates.reload();
  updates.setUpdateRequestHeadersOverride({});
  await updates.setExtraParamAsync("scope", "test");
  expect(await updates.getExtraParamsAsync()).toEqual({});
  const entries = await updates.readLogEntriesAsync();
  entries.push({ message: "consumer mutation" });
  await updates.clearLogEntriesAsync();
  expect(await updates.readLogEntriesAsync()).toEqual([]);
  expect(event).not.toHaveBeenCalled();
  sub.remove();
  expect(warn).toHaveBeenCalledTimes(1);
});
