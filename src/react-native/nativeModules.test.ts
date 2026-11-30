import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { requireNativeComponent, TurboModuleRegistry } from "./nativeModules";
import { View } from "./primitives";

const warnings = developmentWarnings();

describe("native modules and components", () => {
  it("says how to replace a library's native module when code insists on one", () => {
    // Libraries probe with get() and fall back; that stays quiet.
    expect(TurboModuleRegistry.get("RNHapticFeedback")).toBeNull();
    const call = () => TurboModuleRegistry.getEnforcing("RNHapticFeedback");
    expect(call).toThrow("C03_NATIVE_MODULE");
    expect(call).toThrow(/roku\.config\.json "modules"/);
    expect(call).toThrow(/\.roku\.tsx file/);
  });

  it("draws the children of a native component that has no Roku view manager, with one warning", async () => {
    const WebView = requireNativeComponent("RNCWebView");
    const scene = new RecordingSceneGraph(),
      root = createNativeRoot(scene, {
        viewport: { width: 400, height: 300 },
        text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
      });
    try {
      root.render(
        createElement(
          View,
          null,
          createElement(WebView, { style: { width: 10, height: 10 } } as never),
          createElement(WebView, null),
          createElement(requireNativeComponent("RNCWebView"), null),
        ),
      );
      await root.whenCommitted();
      expect(warnings.count("C03_NATIVE_COMPONENT")).toBe(1);
      expect(warnings.all()[0]).toContain("RNCWebView");
      expect(warnings.all()[0]).toContain("roku.config.json");
    } finally {
      root.unmount();
    }
  });
});
