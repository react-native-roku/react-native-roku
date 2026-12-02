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

it("keeps the native observer for a replacement after bulk retirement", () => {
  const name = "native-replacement";
  let nativeCount = 0;
  const emitter = new NativeEventEmitter({
    addListener() {
      nativeCount++;
    },
    removeListeners(count) {
      nativeCount -= count;
    },
  });
  const listener = vi.fn();
  const old = emitter.addListener(name, listener);
  emitter.removeAllListeners(name);
  expect(nativeCount).toBe(0);
  const replacement = emitter.addListener(name, listener);
  try {
    old.remove();
    expect(nativeCount).toBe(1);
    if (nativeCount > 0) DeviceEventEmitter.emit(name, "native observation");
    expect(listener).toHaveBeenCalledExactlyOnceWith("native observation");
  } finally {
    replacement.remove();
  }
  expect(nativeCount).toBe(0);
});

it.each(["single", "all"] as const)(
  "retires %s JavaScript subscriptions even when native cleanup fails",
  async (kind) => {
    const event = `native-removal-${kind}`;
    let refusing = true;
    const remove = vi.fn((_count: number) => {
      if (!refusing) return;
      if (kind === "single") throw Error("native unsubscribe refused");
      return Promise.reject(Error("native bulk unsubscribe rejected"));
    });
    const emitter = new NativeEventEmitter({ addListener() {}, removeListeners: remove });
    const first = vi.fn();
    const remaining = vi.fn();
    const removed = emitter.addListener(event, first);
    emitter.addListener(event, remaining);
    try {
      if (kind === "single") {
        removed.remove();
        removed.remove();
      } else emitter.removeAllListeners(event);
      emitter.emit(event, "after fault");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(first).not.toHaveBeenCalled();
      expect(remaining).toHaveBeenCalledTimes(kind === "single" ? 1 : 0);
      expect(remove).toHaveBeenCalledExactlyOnceWith(kind === "single" ? 1 : 2);
      expect(warnings.count("C03_NATIVE_MODULE")).toBe(1);
      refusing = false;
      const successor = vi.fn();
      emitter.addListener(event, successor);
      emitter.emit(event, "replacement");
      expect(successor).toHaveBeenCalledExactlyOnceWith("replacement");
      emitter.removeAllListeners(event);
      expect(remove).toHaveBeenLastCalledWith(kind === "single" ? 2 : 1);
      expect(emitter.listenerCount(event)).toBe(0);
    } finally {
      DeviceEventEmitter.removeAllListeners(event);
    }
  },
);
