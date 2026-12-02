import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { DeviceEventEmitter, NativeEventEmitter } from "./nativeModules";

const warnings = developmentWarnings();

it("keeps JavaScript event delivery when an explicit native module lookup found nothing", () => {
  const emitter = new NativeEventEmitter(null);
  new NativeEventEmitter(undefined);
  const listener = vi.fn();
  const subscription = emitter.addListener("missing-native", listener);
  try {
    DeviceEventEmitter.emit("missing-native", 42);
    expect(listener).toHaveBeenCalledExactlyOnceWith(42);
    expect(warnings.count("C03_NATIVE_MODULE")).toBe(1);
  } finally {
    subscription.remove();
  }
});

it("keeps a replacement JavaScript listener when an old subscription is removed", () => {
  const emitter = new NativeEventEmitter();
  const listener = vi.fn();
  const old = emitter.addListener("lifetime", listener);
  emitter.removeAllListeners("lifetime");
  const replacement = emitter.addListener("lifetime", listener);
  try {
    old.remove();
    expect(emitter.listenerCount("lifetime")).toBe(1);
    emitter.emit("lifetime", "current");
    expect(listener).toHaveBeenCalledExactlyOnceWith("current");
  } finally {
    replacement.remove();
  }
});
