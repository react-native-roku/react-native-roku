import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetDegradedForTests } from "../host/degrade";
import { installNativeAnimationFrames } from "./nativeTimers";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("__DEV__", true);
  for (const name of [
    "setImmediate",
    "clearImmediate",
    "setInterval",
    "clearInterval",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "requestIdleCallback",
    "cancelIdleCallback",
  ]) {
    vi.stubGlobal(name, undefined);
  }
  installNativeAnimationFrames();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetDegradedForTests();
});

it.each([
  ["immediate", (callback: () => void) => setImmediate(callback), "RNR_IMMEDIATE_CALLBACK"],
  [
    "animation frame",
    (callback: () => void) => requestAnimationFrame(callback),
    "RNR_FRAME_CALLBACK",
  ],
  ["idle", (callback: () => void) => requestIdleCallback(callback), "RNR_IDLE_CALLBACK_FAILURE"],
] as const)("keeps later %s work scheduled when callbacks fail", async (_name, schedule, code) => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const later = vi.fn();
  schedule(() => {
    throw new Error("scheduled work threw");
  });
  schedule(async () => {
    throw new Error("scheduled work rejected");
  });
  schedule(later);
  await vi.advanceTimersByTimeAsync(20);
  expect(later).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls.filter(([received]) => received === code)).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("contains interval failures while preserving subsequent ticks and in-callback cancellation", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const tick = vi
    .fn()
    .mockImplementationOnce(() => {
      throw new Error("first tick threw");
    })
    .mockRejectedValueOnce(new Error("second tick rejected"))
    .mockImplementationOnce(() => clearInterval(handle));
  const handle = setInterval(tick, 1, "payload");
  try {
    await vi.advanceTimersByTimeAsync(10);
    expect(tick.mock.calls).toEqual([["payload"], ["payload"], ["payload"]]);
    expect(warn.mock.calls.filter(([code]) => code === "RNR_INTERVAL_CALLBACK")).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    clearInterval(handle);
  }
});
