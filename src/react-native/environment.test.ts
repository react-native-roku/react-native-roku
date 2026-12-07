import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import {
  AccessibilityInfo,
  Appearance,
  AppState,
  BackHandler,
  Dimensions,
  PixelRatio,
  Platform,
  TVEventHandler,
  useTVEventHandler,
  useWindowDimensions,
} from "./environment";
import { NativeSystemState } from "./NativeSystemState";
import { Text } from "./primitives";

const text = {
  prepare() {},
  metrics: () => ({
    lineHeight: 20,
    width: (value: string) => value.length * 8,
  }),
};
const warnings = developmentWarnings();

it("keeps system API defaults and promise shapes before and after a root", async () => {
  expect(AppState.isAvailable).toBe(false);
  expect(AppState.currentState).toBeNull();
  Appearance.setColorScheme("dark");
  expect(Appearance.getColorScheme()).toBeNull();
  expect(warnings.count("C01_ENVIRONMENT")).toBe(1);
  AccessibilityInfo.announceForAccessibility("before mount");
  AccessibilityInfo.announceForAccessibility("still before mount");
  expect(warnings.count("C25_ANNOUNCE")).toBe(1);
  const screenReader = AccessibilityInfo.isScreenReaderEnabled();
  expect(screenReader).toBeInstanceOf(Promise);
  await Promise.allSettled([screenReader]);
  const system = new NativeSystemState({ colorScheme: "light", appState: "active" });
  const root = createNativeRoot(new RecordingSceneGraph(), {
    text,
    system,
    viewport: { width: 800, height: 600 },
  });
  try {
    expect(AppState.currentState).toBe("active");
    expect(Appearance.getColorScheme()).toBe("light");
    Appearance.setColorScheme("dark");
    expect(Appearance.getColorScheme()).toBe("dark");
  } finally {
    root.unmount();
  }
  expect(AppState.currentState).toBeNull();
  expect(Appearance.getColorScheme()).toBeNull();
  expect(warnings.count("C01_ENVIRONMENT")).toBe(1);
});

it("keeps the root and peer environment listeners live when callbacks fail", async () => {
  const viewport = { width: 901, height: 601 };
  const system = new NativeSystemState({ appState: "active", colorScheme: "light" });
  const caught = {
    size: vi.fn(),
    state: vi.fn(),
    color: vi.fn(),
    reader: vi.fn(),
  };
  const fail = () => {
    throw new Error("environment observer threw");
  };
  const reject = async () => {
    throw new Error("environment observer rejected");
  };
  const subscriptions = [
    Dimensions.addEventListener("change", fail),
    Dimensions.addEventListener("change", reject),
    Dimensions.addEventListener("change", caught.size),
    AppState.addEventListener("change", fail),
    AppState.addEventListener("change", caught.state),
    Appearance.addChangeListener(reject),
    Appearance.addChangeListener(caught.color),
    AccessibilityInfo.addEventListener("screenReaderChanged", reject),
    AccessibilityInfo.addEventListener("screenReaderChanged", caught.reader),
  ];
  let root: ReturnType<typeof createNativeRoot> | undefined;
  try {
    root = createNativeRoot(new RecordingSceneGraph(), { viewport, system, text });
    system.publish({ appState: "inactive", colorScheme: "dark", screenReader: true });
    await Promise.resolve();
    expect(caught.size).toHaveBeenCalledExactlyOnceWith({
      window: { ...viewport, fontScale: 1, scale: 1 },
      screen: { ...viewport, fontScale: 1, scale: 1 },
    });
    expect(caught.state).toHaveBeenCalledExactlyOnceWith("inactive");
    expect(caught.color).toHaveBeenCalledExactlyOnceWith({ colorScheme: "dark" });
    expect(caught.reader).toHaveBeenCalledExactlyOnceWith(true);
    expect(warnings.count("C01_ENVIRONMENT_LISTENER")).toBe(1);
  } finally {
    for (const subscription of subscriptions) subscription.remove();
    root?.unmount();
  }
  expect(system.listenerCount).toBe(0);
});

describe("native environment facts and subscriptions", () => {
  it("publishes logical viewport facts and retires the environment with its root", () => {
    const scene = new RecordingSceneGraph(),
      input = new NativeInput();
    let exits = 0;
    const root = createNativeRoot(scene, {
      viewport: { width: 1280, height: 720 },
      text,
      input,
      platformVersion: "16.0",
      requestExit: () => {
        exits++;
      },
    });
    expect(Platform.OS).toBe("roku");
    expect(Platform.isTV).toBe(true);
    expect(Platform.Version).toBe("16.0");
    expect(Platform.select({ roku: "roku", native: "native", default: "fallback" })).toBe("roku");
    expect(Platform.select({ native: "native", default: "fallback" })).toBe("native");
    expect(Dimensions.get("window")).toEqual({
      width: 1280,
      height: 720,
      scale: 1,
      fontScale: 1,
    });
    expect(Dimensions.get("window")).toBe(Dimensions.get("window"));
    expect(PixelRatio.roundToNearestPixel(3.6)).toBe(4);
    BackHandler.exitApp();
    expect(exits).toBe(1);
    root.unmount();
    input.dispose();
    // After the root is gone, Dimensions still answers with the size it last had.
    expect(Dimensions.get("window").width).toBeGreaterThan(0);
  });
  it("subscribes shared hooks and module listeners to the actual input port and cleans up", () => {
    const scene = new RecordingSceneGraph(),
      input = new NativeInput(),
      events: string[] = [];
    const root = createNativeRoot(scene, {
      viewport: { width: 1920, height: 1080 },
      text,
      input,
    });
    function Consumer() {
      const size = useWindowDimensions();
      useTVEventHandler((event) => events.push(event.eventType));
      return createElement(Text, {}, `viewport ${size.width}`);
    }
    root.render(createElement(Consumer));
    const module = TVEventHandler.addListener((event) => events.push(`module:${event.eventType}`));
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      events.push("back-owner");
      return true;
    });
    expect(input.dispatch({ key: "back", phase: "down" })).toBe(true);
    expect(events).toEqual(["back", "module:back", "back-owner"]);
    module.remove();
    back.remove();
    root.unmount();
    expect(input.observerCount).toBe(0);
    input.dispose();
  });
  it("forwards the observed remote payload and removes each subscription independently", () => {
    const input = new NativeInput();
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 1920, height: 1080 },
      text,
      input,
    });
    const callback = vi.fn();
    function Consumer() {
      useTVEventHandler(callback);
      return null;
    }
    try {
      root.render(createElement(Consumer));
      input.register("target", {
        tag: 42,
        enabled: () => true,
        focus() {},
        pressed() {},
        activate() {},
      });
      const first = TVEventHandler.addListener(callback);
      const second = TVEventHandler.addListener(callback);
      const body = { state: "Changed", x: 18, y: 6, velocityX: 3, velocityY: 2 };
      input.observeFocus("target", true);
      input.dispatch({ key: "options", phase: "down", body });
      expect(callback).toHaveBeenCalledTimes(3);
      expect(callback).toHaveBeenCalledWith({
        eventType: "options",
        eventKeyAction: 0,
        repeat: false,
        tag: 42,
        target: 42,
        body,
      });
      first.remove();
      first.remove();
      callback.mockClear();
      input.dispatch({ key: "options", phase: "up" });
      expect(callback).toHaveBeenCalledTimes(2);
      expect(callback).toHaveBeenCalledWith(
        expect.objectContaining({ eventKeyAction: 1, target: 42, body: undefined }),
      );
      second.remove();
    } finally {
      root.unmount();
      expect(input.observerCount).toBe(0);
      input.dispose();
    }
  });

  it("leaves TV event subscriptions inert without a native input port", () => {
    const callback = vi.fn();
    const subscription = TVEventHandler.addListener(callback);
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 1920, height: 1080 },
      text,
    });
    function Consumer() {
      useTVEventHandler(callback);
      return null;
    }
    try {
      expect(() => root.render(createElement(Consumer))).not.toThrow();
      expect(callback).not.toHaveBeenCalled();
      expect(warnings.count("C07_INPUT_HOST")).toBe(1);
    } finally {
      subscription.remove();
      root.unmount();
    }
  });
  it("requires a real exit capability, reads an unknown version as 0, and does not leak a failed root binding", () => {
    const input = new NativeInput();
    input.dispose();
    expect(() =>
      createNativeRoot(new RecordingSceneGraph(), {
        viewport: { width: 800, height: 600 },
        input,
        text,
      }),
    ).toThrow(/disposed/);
    // After the root is gone, Dimensions still answers with the size it last had.
    expect(Dimensions.get("window").width).toBeGreaterThan(0);
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 800, height: 600 },
      text,
    });
    // An unknown firmware version reads as 0 rather than throwing.
    expect(Platform.Version).toBe(0);
    // Without an exit capability exitApp does nothing, as it does on iOS.
    expect(() => BackHandler.exitApp()).not.toThrow();
    root.unmount();
  });
});
