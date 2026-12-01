import { afterEach, expect, it, vi } from "vitest";
import {
  AccessibilityInfo,
  AppState,
  bindNativeEnvironment,
  Dimensions,
  PixelRatio,
  Platform,
} from "./environment";
import { NativeSystemState } from "./NativeSystemState";
import { Alert } from "./alert";
import { pendingAlerts } from "./alertQueue";
import { StyleSheet } from "./styleSheet";
import { Linking } from "./linking";
import { InteractionManager } from "./interactionManager";
import { LogBox } from "./systemModules";
import { Share } from "./nativeModules";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  Linking.removeAllListeners();
  InteractionManager.setDeadline(0);
});

it("reads the mounted accessibility service, queues real announcements and retains platform defaults", async () => {
  const announce = vi.fn(),
    system = new NativeSystemState({ screenReader: true }, announce);
  expect(AppState.isAvailable).toBe(false);
  const release = bindNativeEnvironment({ system, viewport: { width: 800, height: 450 } });
  try {
    expect(AppState.isAvailable).toBe(true);
    expect(await AccessibilityInfo.isAccessibilityServiceEnabled()).toBe(true);
    system.publish({ screenReader: false });
    expect(await AccessibilityInfo.isAccessibilityServiceEnabled()).toBe(false);
    AccessibilityInfo.announceForAccessibilityWithOptions("A", { queue: true, priority: "high" });
    expect(announce).toHaveBeenCalledWith("A", { queue: true });
    expect(await AccessibilityInfo.getRecommendedTimeoutMillis(945)).toBe(945);
    for (const key of [
      "isBoldTextEnabled",
      "isDarkerSystemColorsEnabled",
      "isGrayscaleEnabled",
      "isHighTextContrastEnabled",
      "isInvertColorsEnabled",
      "isReduceTransparencyEnabled",
      "prefersCrossFadeTransitions",
    ] as const)
      expect(await AccessibilityInfo[key](), key).toBe(false);
    Dimensions.set({ window: { width: 1, height: 1 } });
    PixelRatio.startDetecting();
    expect(Dimensions.get("window")).toMatchObject({ width: 800, height: 450, scale: 1 });
    expect(PixelRatio.get()).toBe(1);
    expect(Platform.isDisableAnimations).toBe(false);
  } finally {
    release();
  }
  expect(AppState.isAvailable).toBe(false);
});

it("accepts cosmetic APIs without invoking a text response or attaching native styles and log overlays", async () => {
  const callback = vi.fn(),
    before = pendingAlerts();
  Alert.prompt("Enter a value", "", callback);
  expect(pendingAlerts()).toBe(before);
  expect(callback).not.toHaveBeenCalled();
  StyleSheet.setStyleAttributePreprocessor("opacity", callback);
  expect(StyleSheet.flatten({ opacity: 0.4 })).toEqual({ opacity: 0.4 });
  expect(callback).not.toHaveBeenCalled();
  LogBox.install();
  LogBox.addConsoleLog("warn", "example");
  LogBox.addException(new Error("fixture"));
  LogBox.addLog({ level: "warn" });
  LogBox.clearAllLogs();
  expect(LogBox.isInstalled()).toBe(false);
  expect(Share.sharedAction).toBe("sharedAction");
  expect((await Share.share()).action).toBe(Share.dismissedAction);
});

it("supports explicit URL event delivery with scoped removals and rejects an Android intent", async () => {
  const a = vi.fn(),
    b = vi.fn(),
    scope = {};
  const first = Linking.addListener("url", a, scope),
    second = Linking.addEventListener("url", b);
  expect(Linking.listenerCount("url")).toBe(2);
  Linking.emit("url", { url: "example:open" });
  expect(a.mock.contexts).toEqual([scope]);
  expect(b).toHaveBeenCalledWith({ url: "example:open" });
  first.remove();
  first.remove();
  expect(Linking.listenerCount("url")).toBe(1);
  Linking.removeAllListeners("url");
  second.remove();
  expect(Linking.listenerCount("url")).toBe(0);
  await expect(Linking.sendIntent("android.intent.action.VIEW")).rejects.toThrow(
    "C09_EXTERNAL_URL",
  );
});

it("announces interaction edges once, respects listener removal and yields queued work at the configured deadline", async () => {
  vi.useFakeTimers();
  const order: string[] = [],
    scope = {},
    start = vi.fn(function (this: unknown) {
      expect(this).toBe(scope);
      order.push("start");
    });
  const a = InteractionManager.addListener(
    InteractionManager.Events.interactionStart,
    start,
    scope,
  );
  const b = InteractionManager.addListener(InteractionManager.Events.interactionComplete, () =>
    order.push("done"),
  );
  const one = InteractionManager.createInteractionHandle(),
    two = InteractionManager.createInteractionHandle();
  InteractionManager.clearInteractionHandle(one);
  expect(order).toEqual(["start"]);
  InteractionManager.clearInteractionHandle(two);
  InteractionManager.clearInteractionHandle(two);
  a.remove();
  b.remove();
  expect(order).toEqual(["start", "done"]);
  let tick = 0;
  vi.spyOn(performance, "now").mockImplementation(() => ++tick);
  InteractionManager.setDeadline(1);
  InteractionManager.runAfterInteractions(() => order.push("first"));
  InteractionManager.runAfterInteractions(() => order.push("second"));
  await vi.advanceTimersToNextTimerAsync();
  expect(order.at(-1)).toBe("first");
  await vi.advanceTimersToNextTimerAsync();
  expect(order.at(-1)).toBe("second");
});
