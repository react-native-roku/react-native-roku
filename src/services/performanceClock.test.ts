import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { installNativeAnimationFrames } from "./nativeTimers";

const warnings = developmentWarnings();
afterEach(() => vi.useRealTimers());

it("fills missing timing methods in a partial host clock and clamps wall-clock changes", () => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  const partial = { timeOrigin: 1000 };
  vi.stubGlobal("performance", partial);
  installNativeAnimationFrames();
  vi.setSystemTime(1030);
  expect(performance.now()).toBe(30);
  vi.setSystemTime(1010);
  expect(performance.now()).toBe(30);
  expect(globalThis.performance).toBe(partial);
  expect(performance.mark("boot", { detail: "first frame" }).toJSON()).toEqual({
    name: "boot",
    entryType: "mark",
    startTime: 30,
    detail: "first frame",
    duration: 0,
  });
  expect(performance.mark("begin", { startTime: 8 }).startTime).toBe(8);
  expect(() => performance.mark("invalid", { startTime: -1 })).toThrow(TypeError);
  expect(warnings.count("RNR_PERFORMANCE_MARK")).toBe(1);
});

it("keeps host timing capabilities that are already installed", () => {
  const clock = { now: vi.fn(), mark: vi.fn() };
  vi.stubGlobal("performance", clock);
  installNativeAnimationFrames();
  expect(performance.now).toBe(clock.now);
  expect(performance.mark).toBe(clock.mark);
  expect(warnings.count("RNR_PERFORMANCE_MARK")).toBe(0);
});
