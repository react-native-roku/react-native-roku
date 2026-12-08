import { expect, it, vi } from "vitest";
import { AppState, bindNativeEnvironment, Dimensions, PixelRatio } from "./environment";
import { NativeSystemState } from "./NativeSystemState";

it("delivers the logical viewport to early listeners, suppresses nested duplicates and retires listeners", () => {
  const changed = vi.fn();
  const subscription = Dimensions.addEventListener("change", changed);
  const first = { viewport: { width: 1280, height: 720 } };
  const firstRelease = bindNativeEnvironment(first);
  try {
    const expected = { width: 1280, height: 720, scale: 1, fontScale: 1 };
    expect(changed).toHaveBeenCalledExactlyOnceWith({ window: expected, screen: expected });
    expect(Dimensions.get("window")).toEqual(expected);
    expect(Dimensions.get("screen")).toEqual(expected);
    expect(PixelRatio.get()).toBe(1);
    expect(PixelRatio.getFontScale()).toBe(1);
    expect(PixelRatio.getPixelSizeForLayoutSize(3.6)).toBe(4);
    const releaseNested = bindNativeEnvironment(first);
    releaseNested();
    expect(changed).toHaveBeenCalledOnce();
  } finally {
    firstRelease();
  }
  const nextRelease = bindNativeEnvironment({ viewport: { width: 800, height: 600 } });
  try {
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed.mock.lastCall?.[0].window).toMatchObject({ width: 800, height: 600 });
  } finally {
    subscription.remove();
    nextRelease();
  }
  const finalRelease = bindNativeEnvironment(first);
  try {
    expect(changed).toHaveBeenCalledTimes(2);
  } finally {
    finalRelease();
  }
});

it("delivers AppState memory warnings without duplicating lifecycle change events", () => {
  const change = vi.fn(),
    memory = vi.fn();
  const system = new NativeSystemState({ appState: "active" });
  const memorySubscription = AppState.addEventListener("memoryWarning", memory);
  const changeSubscription = AppState.addEventListener("change", change);
  const release = bindNativeEnvironment({ system, viewport: { width: 800, height: 600 } });
  try {
    system.publishMemoryWarning();
    expect(memory).toHaveBeenCalledOnce();
    expect(change).not.toHaveBeenCalled();
    system.publish({ appState: "background" });
    expect(change).toHaveBeenCalledExactlyOnceWith("background");
    expect(memory).toHaveBeenCalledOnce();
    memorySubscription.remove();
    system.publishMemoryWarning();
    expect(memory).toHaveBeenCalledOnce();
  } finally {
    memorySubscription.remove();
    changeSubscription.remove();
    release();
  }
});
