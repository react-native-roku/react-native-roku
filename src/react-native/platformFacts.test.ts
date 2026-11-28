import { createElement } from "react";
import { describe, expect, it } from "vitest";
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
    // No iOS/Android fallback.
    expect(Platform.select({ ios: 1, android: 2, default: 3 } as never)).toBe(3);
  });

  it("is readable without a mounted root and reports an unknown OS version as 0", () => {
    expect(Platform.Version).toBe(0);
    expect(Platform.constants.isTesting).toBe(false);
    expect(Platform.constants.reactNativeVersion).toMatchObject({ major: 0, minor: 86 });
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
