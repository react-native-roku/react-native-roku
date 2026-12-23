import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { NativeSystemState } from "./NativeSystemState";
import { AccessibilityInfo, Appearance, AppState, bindNativeEnvironment } from "./environment";
import { createNativeRoot } from "./createNativeRoot";

import { View } from "./primitives";

const text = {
  prepare() {},
  metrics: () => ({
    lineHeight: 20,
    width: (value: string) => value.length * 8,
  }),
};
const warnings = developmentWarnings();
describe("host system facts and safe-area geometry", () => {
  it.each([false, true])(
    "updates import-time defaults after a root mounts (delayed %s)",
    async (delayed) => {
      const motion: boolean[] = [],
        reader: boolean[] = [];
      void AccessibilityInfo.isReduceMotionEnabled().then((value) => motion.push(value));
      void AccessibilityInfo.isScreenReaderEnabled().then((value) => reader.push(value));
      const motionSubscription = AccessibilityInfo.addEventListener(
        "reduceMotionChanged",
        (value) => motion.push(value),
      );
      const readerSubscription = AccessibilityInfo.addEventListener(
        "screenReaderChanged",
        (value) => reader.push(value),
      );
      if (delayed) await Promise.resolve();
      const system = new NativeSystemState({ reduceMotion: false, screenReader: true });
      const unmount = bindNativeEnvironment({ system, viewport: { width: 800, height: 600 } });
      try {
        await Promise.resolve();
        expect(motion).toEqual([true, false]);
        expect(reader).toEqual([false, true]);
        system.publish({ reduceMotion: true, screenReader: false });
        expect(motion).toEqual([true, false, true]);
        expect(reader).toEqual([false, true, false]);
      } finally {
        motionSubscription.remove();
        readerSubscription.remove();
        unmount();
      }
    },
  );

  it("syncs only still-subscribed listeners with the latest mounted preferences", async () => {
    const events: string[] = [];
    const listen = (name: string) =>
      AccessibilityInfo.addEventListener("reduceMotionChanged", (value) =>
        events.push(name + "=" + value),
      );
    const system = new NativeSystemState({ reduceMotion: false });
    const mount = () => bindNativeEnvironment({ system, viewport: { width: 800, height: 600 } });
    const active = listen("active");
    const removed = listen("removed");
    const dispose = mount();
    dispose();
    await Promise.resolve();
    expect(events).toEqual([]);
    const unmount = mount();
    removed.remove();
    const late = listen("late");
    try {
      system.publish({ reduceMotion: true });
      await Promise.resolve();
      expect(events).toEqual(["late=true", "active=true"]);
    } finally {
      late.remove();
      active.remove();
      unmount();
    }
    expect(system.listenerCount).toBe(0);
  });

  it("uses safe AccessibilityInfo defaults and forwards actual system changes with cleanup", async () => {
    const announcements: string[] = [],
      events: unknown[] = [];
    const system = new NativeSystemState({}, (message) => announcements.push(message));
    await expect(AccessibilityInfo.isScreenReaderEnabled()).resolves.toBe(false);
    await expect(AccessibilityInfo.isReduceMotionEnabled()).resolves.toBe(true);
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 800, height: 600 },
      text,
      system,
    });
    expect(AppState.currentState).toBeNull();
    expect(Appearance.getColorScheme()).toBeNull();
    await expect(AccessibilityInfo.isReduceMotionEnabled()).resolves.toBe(true);
    await expect(AccessibilityInfo.isScreenReaderEnabled()).resolves.toBe(false);
    await expect(AccessibilityInfo.isAccessibilityServiceEnabled()).resolves.toBe(false);
    await expect(system.isReduceMotionEnabled()).rejects.toMatchObject({
      code: "C25_PREFERENCE_PENDING",
    });
    await expect(system.isScreenReaderEnabled()).rejects.toMatchObject({
      code: "C25_PREFERENCE_PENDING",
    });
    expect(warnings.count("C25_PREFERENCE_PENDING")).toBe(2);
    const subscriptions = [
      AppState.addEventListener("change", (value) => events.push(["state", value])),
      Appearance.addChangeListener((value) => events.push(["appearance", value.colorScheme])),
      AccessibilityInfo.addEventListener("reduceMotionChanged", (value) =>
        events.push(["motion", value]),
      ),
      AccessibilityInfo.addEventListener("screenReaderChanged", (value) =>
        events.push(["reader", value]),
      ),
    ];
    system.publish({
      appState: "active",
      colorScheme: "dark",
      reduceMotion: false,
      screenReader: true,
    });
    expect(await AccessibilityInfo.isReduceMotionEnabled()).toBe(false);
    expect(await AccessibilityInfo.isScreenReaderEnabled()).toBe(true);
    expect(await AccessibilityInfo.isAccessibilityServiceEnabled()).toBe(true);
    Appearance.setColorScheme("light");
    system.publish({ colorScheme: "light" }); // Override already light: no duplicate effective appearance.
    Appearance.setColorScheme("unspecified");
    system.publish({ appState: "background", colorScheme: "dark" });
    AccessibilityInfo.announceForAccessibility("Playback paused");
    expect(announcements).toEqual(["Playback paused"]);
    expect(events).toEqual([
      ["state", "active"],
      ["appearance", "dark"],
      ["motion", false],
      ["reader", true],
      ["appearance", "light"],
      ["state", "background"],
      ["appearance", "dark"],
    ]);
    subscriptions.forEach((subscription) => subscription.remove());
    root.unmount();
    expect(system.listenerCount).toBe(0);
    system.publish({ appState: "active" });
    expect(events).toHaveLength(7);
  });

  it("Appearance auto follows the host again after a light or dark override", () => {
    const system = new NativeSystemState({ colorScheme: "dark" });
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 800, height: 600 },
      text,
      system,
    });
    const observed: (string | null)[] = [];
    const subscription = Appearance.addChangeListener(({ colorScheme }) =>
      observed.push(colorScheme),
    );
    try {
      Appearance.setColorScheme("light");
      Appearance.setColorScheme("auto");
      expect(Appearance.getColorScheme()).toBe("dark");
      Appearance.setColorScheme("auto");
      system.publish({ colorScheme: "light" });
      Appearance.setColorScheme("dark");
      system.publish({ colorScheme: null });
      Appearance.setColorScheme("auto");
      expect(Appearance.getColorScheme()).toBeNull();
      Appearance.setColorScheme("dark");
      Appearance.setColorScheme(null);
      expect(observed).toEqual(["light", "dark", "light", "dark", null, "dark", null]);
    } finally {
      subscription.remove();
      root.unmount();
    }
  });
});
