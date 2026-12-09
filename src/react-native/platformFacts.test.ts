import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDevWarnings } from "./devWarning";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Platform, useColorScheme } from "./environment";
import { NativeSystemState } from "./NativeSystemState";
import { Text } from "./primitives";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

describe("Platform facts", () => {
  it("keeps the Roku identity and select semantics", () => {
    expect(Platform.OS).toBe("roku");
    expect(Platform.isTV).toBe(true);
    expect(Platform.isTVOS).toBe(false);
    expect(Platform.isVision).toBe(false);
    expect(Platform.isTesting).toBe(false);
    expect(Platform.isPad).toBe(false);
    expect(Platform.select({ roku: 1, native: 2, default: 3 })).toBe(1);
    expect(Platform.select({ native: 2, default: 3 })).toBe(2);
    expect(Platform.select({ default: 3 })).toBe(3);
    // android and ios only count when nothing Roku-shaped is given.
    expect(Platform.select({ ios: 1, android: 2, default: 3 })).toBe(3);
    expect(Platform.select({ ios: 1, android: 2, native: 3 })).toBe(3);
  });

  it("is readable without a mounted root and reports an unknown OS version as 0", () => {
    expect(Platform.Version).toBe(0);
    expect(Platform.constants.isTesting).toBe(false);
    expect(Platform.constants.reactNativeVersion).toEqual({
      major: 0,
      minor: 88,
      patch: 1,
      prerelease: null,
    });
    expect(Platform.constants).not.toHaveProperty("osVersion");
  });

  it("reports the host's OS version while a root is mounted", () => {
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        text,
        viewport: { width: 800, height: 600 },
        platformVersion: "15.0",
      });
    try {
      expect(Platform.Version).toBe("15.0");
      expect(Platform.constants.osVersion).toBe("15.0");
    } finally {
      root.unmount();
    }
    expect(Platform.Version).toBe(0);
  });

  it("reports a numeric host version as given and a string in constants", () => {
    const root = createNativeRoot(new RecordingSceneGraph(), {
      text,
      viewport: { width: 800, height: 600 },
      platformVersion: 14,
    });
    try {
      expect(Platform.Version).toBe(14);
      expect(Platform.constants.osVersion).toBe("14");
    } finally {
      root.unmount();
    }
  });
});

describe("useColorScheme", () => {
  it("follows Appearance changes and unsubscribes on unmount", async () => {
    const system = new NativeSystemState({ appState: "active", colorScheme: "light" }),
      scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, { text, system, viewport: { width: 800, height: 600 } }),
      seen: unknown[] = [];
    function Probe() {
      const scheme = useColorScheme();
      seen.push(scheme);
      return createElement(Text, {}, String(scheme));
    }
    try {
      root.render(createElement(Probe));
      await root.whenCommitted();
      expect(seen.at(-1)).toBe("light");
      root.runSync(() => system.setColorScheme("dark"));
      await root.whenCommitted();
      expect(seen.at(-1)).toBe("dark");
      root.runSync(() => system.setColorScheme("unspecified"));
      await root.whenCommitted();
      expect(seen.at(-1)).toBe("light");
      root.render(null);
      await root.whenCommitted();
      const renders = seen.length;
      root.runSync(() => system.setColorScheme("dark"));
      await root.whenCommitted();
      expect(seen.length).toBe(renders);
    } finally {
      root.unmount();
    }
    expect(system.listenerCount).toBe(0);
  });
});

describe("Platform.select Android-flavoured fallback", () => {
  const dev = globalThis as { __DEV__?: boolean };
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    resetDevWarnings();
    dev.__DEV__ = true;
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    delete dev.__DEV__;
    warn.mockRestore();
  });

  it("falls back to android, then ios, only after roku, native and default", () => {
    expect(Platform.select({ ios: "i", android: "a" })).toBe("a");
    expect(Platform.select({ ios: "i" })).toBe("i");
    expect(Platform.select({} as never)).toBeUndefined();
    expect(Platform.select({ roku: "r", android: "a" })).toBe("r");
    expect(Platform.select({ native: "n", android: "a", ios: "i" })).toBe("n");
    expect(Platform.select({ default: "d", android: "a", ios: "i" })).toBe("d");
    // The Roku-shaped keys stay quiet.
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("warns once in development, naming the keys", () => {
    expect(Platform.select({ ios: 1, android: 2 })).toBe(2);
    expect(Platform.select({ ios: 3 })).toBe(3);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toBe("RNR_PLATFORM_SELECT_FALLBACK");
    expect(warn.mock.calls[0]![1]).toMatch(/keys: ios, android\)/);
    expect(warn.mock.calls[0]![1]).toMatch(/using "android"/);
  });

  it("returns nested objects and functions as given, without calling them", () => {
    const nested = { padding: { top: 1 } },
      fn = vi.fn(() => "called");
    expect(Platform.select({ android: nested })).toBe(nested);
    expect(Platform.select({ ios: fn })).toBe(fn);
    expect(fn).not.toHaveBeenCalled();
    expect(Platform.select({ android: { ios: 1 }, default: { android: 2 } })).toEqual({
      android: 2,
    });
  });

  it("is silent in production and when __DEV__ is false", () => {
    dev.__DEV__ = false;
    expect(Platform.select({ android: 1 })).toBe(1);
    delete dev.__DEV__;
    expect(Platform.select({ ios: 2 })).toBe(2);
    expect(warn).not.toHaveBeenCalled();
  });
});
