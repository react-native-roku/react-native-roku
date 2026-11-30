import { expect, it } from "vitest";
import { requireNativeComponent, TurboModuleRegistry } from "./nativeModules";

it("says how to replace a library's native part when code asks for one", () => {
  // Libraries probe with get() and fall back; that stays quiet.
  expect(TurboModuleRegistry.get("RNHapticFeedback")).toBeNull();
  for (const [call, code] of [
    [() => TurboModuleRegistry.getEnforcing("RNHapticFeedback"), "C03_NATIVE_MODULE"],
    [() => requireNativeComponent("RNCWebView"), "C03_NATIVE_COMPONENT"],
  ] as const) {
    expect(call).toThrow(code);
    expect(call).toThrow(/roku\.config\.json "modules"/);
    expect(call).toThrow(/\.roku\.tsx file/);
  }
});
