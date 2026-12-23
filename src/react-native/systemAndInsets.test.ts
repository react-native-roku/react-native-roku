import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { NativeSystemState } from "./NativeSystemState";
import { AccessibilityInfo, Appearance, AppState, bindNativeEnvironment } from "./environment";
import { createNativeRoot } from "./createNativeRoot";
import { SafeAreaListener, SafeAreaProvider, SafeAreaView, useSafeAreaFrame } from "./safeArea";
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

  it("SafeAreaListener reports the insets and frame after it mounts, and again when they change", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { viewport: { width: 800, height: 600 }, text });
    const reports: unknown[] = [];
    const draw = (top: number) =>
      createElement(
        SafeAreaProvider,
        {
          initialMetrics: {
            insets: { top, right: 0, bottom: 0, left: 0 },
            frame: { x: 0, y: 0, width: 800, height: 600 },
          },
        },
        createElement(
          SafeAreaListener,
          { onChange: (metrics: unknown) => reports.push(metrics) },
          createElement(View, { style: { width: 20, height: 10 } }),
        ),
      );
    root.render(draw(12));
    await root.whenCommitted();
    expect(reports).toEqual([
      {
        insets: { top: 12, right: 0, bottom: 0, left: 0 },
        frame: { x: 0, y: 0, width: 800, height: 600 },
      },
    ]);
    root.render(draw(12));
    await root.whenCommitted();
    expect(reports).toHaveLength(1);
    root.render(draw(20));
    await root.whenCommitted();
    expect(reports).toHaveLength(2);
    expect((reports[1] as { insets: { top: number } }).insets.top).toBe(20);
  });

  it("keeps later safe-area measurements live after callbacks throw or reject", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { viewport: { width: 800, height: 600 }, text });
    const observed: Array<[number, number]> = [];
    const failure = new Error("safe-area observer failed");
    const draw = (top: number) =>
      createElement(
        SafeAreaProvider,
        {
          initialMetrics: {
            insets: { top, right: 0, bottom: 0, left: 0 },
            frame: { x: 0, y: 0, width: 800, height: 600 - top },
          },
        },
        createElement(SafeAreaListener, {
          onChange({ insets, frame }) {
            observed.push([insets.top, frame.height]);
            if (top === 12) throw failure;
            if (top === 20) return Promise.reject(failure);
          },
        }),
      );
    try {
      for (const top of [12, 20, 24]) {
        root.render(draw(top));
        await root.whenCommitted();
      }
      expect(observed).toEqual([
        [12, 588],
        [20, 580],
        [24, 576],
      ]);
      expect(warnings.count("C03_SAFE_AREA_CALLBACK")).toBe(1);
    } finally {
      root.unmount();
    }
  });

  it("uses the inset and point padding when a safe-area edge uses percentage padding", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { viewport: { width: 800, height: 600 }, text });
    const draw = (top: number) =>
      createElement(
        SafeAreaProvider,
        {
          initialMetrics: {
            insets: { top, right: 0, bottom: 0, left: 8 },
            frame: { x: 0, y: 0, width: 800, height: 600 },
          },
        },
        createElement(
          SafeAreaView,
          {
            edges: ["top", "left"],
            style: {
              width: 200,
              height: 100,
              paddingTop: "10%",
              paddingLeft: "20%",
              paddingVertical: 5,
            },
          },
          createElement(View, { nativeID: "safe-content", style: { width: 20, height: 10 } }),
        ),
      );
    const content = () =>
      [...scene.nodes.values()].find((node) => node.fields.id === "safe-content");
    try {
      root.render(draw(12));
      await root.whenCommitted();
      expect(content()?.fields.translation).toEqual([8, 17]);
      root.render(draw(20));
      await root.whenCommitted();
      expect(content()?.fields.translation).toEqual([8, 25]);
      expect(warnings.count("C03_SAFE_AREA")).toBe(1);
    } finally {
      root.unmount();
    }
  });

  it("takes safe-area edges as a record of modes: additive adds, maximum keeps the larger, a missing edge is off", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, { viewport: { width: 800, height: 600 }, text });
    const draw = (edges: object, padding: number) =>
      createElement(
        SafeAreaProvider,
        {
          initialMetrics: {
            insets: { top: 12, right: 0, bottom: 0, left: 8 },
            frame: { x: 0, y: 0, width: 800, height: 600 },
          },
        },
        createElement(
          SafeAreaView,
          { edges, style: { width: 200, height: 100, padding } },
          createElement(View, { nativeID: "safe-content", style: { width: 20, height: 10 } }),
        ),
      );
    const content = () =>
      [...scene.nodes.values()].find((node) => node.fields.id === "safe-content");
    try {
      // top: 5 + 12; left: the larger of 5 and 8.
      root.render(draw({ top: "additive", left: "maximum" }, 5));
      await root.whenCommitted();
      expect(content()?.fields.translation).toEqual([8, 17]);
      // left: the larger of 20 and 8; top is left out, so it is off.
      root.render(draw({ left: "maximum" }, 20));
      await root.whenCommitted();
      expect(content()?.fields.translation).toEqual([20, 20]);
      root.render(draw({ top: "off", left: "off" }, 3));
      await root.whenCommitted();
      expect(content()?.fields.translation).toEqual([3, 3]);
    } finally {
      root.unmount();
    }
  });

  it("adds only selected safe-area edges to existing padding and keeps decoration bounds independent", async () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 800, height: 600 },
      text,
    });
    let frame: unknown;
    function Consumer() {
      frame = useSafeAreaFrame();
      return createElement(View, { style: { width: 20, height: 10 } });
    }
    root.render(
      createElement(
        SafeAreaProvider,
        {
          initialMetrics: {
            insets: { top: 12, right: 4, bottom: 6, left: 8 },
            frame: { x: 0, y: 0, width: 800, height: 600 },
          },
        },
        createElement(
          SafeAreaView,
          {
            edges: ["top", "left"],
            style: {
              width: 200,
              height: 100,
              padding: 10,
              borderWidth: 2,
              borderLeftWidth: 5,
              // One colour keeps the edges as rectangles; sides of different
              // colours are drawn mitred (MiteredBorder.test.ts).
              borderColor: "red",
              backgroundColor: "blue",
            },
          },
          createElement(Consumer),
        ),
      ),
    );
    await root.whenCommitted();
    expect(frame).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    const children = scene.root.children[0].children;
    expect(children[0].fields).toMatchObject({
      width: 200,
      height: 100,
      translation: [0, 0],
      color: "0x0000FFFF",
    });
    expect(children[1].fields).toMatchObject({
      width: 200,
      height: 2,
      translation: [0, 0],
    });
    expect(children[2].fields).toMatchObject({
      width: 200,
      height: 2,
      translation: [0, 98],
    });
    expect(children[3].fields).toMatchObject({
      width: 5,
      height: 100,
      translation: [0, 0],
      color: "0xFF0000FF",
    });
    expect(children[4].fields).toMatchObject({
      width: 2,
      height: 100,
      translation: [198, 0],
    });
    expect(children[5].fields.translation).toEqual([23, 24]);
    root.unmount();
    expect(scene.nodes.size).toBe(1);
  });
});
