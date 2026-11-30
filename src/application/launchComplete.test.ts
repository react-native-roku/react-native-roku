import { afterEach, expect, it, vi } from "vitest";
import {
  beginLaunch,
  holdLaunchComplete,
  launchCommitted,
  launchHoldWarningMs,
  releaseLaunchComplete,
} from "./launchComplete";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("signals at the first commit when nothing holds the launch", () => {
  beginLaunch();
  const signal = vi.fn();
  launchCommitted(signal);
  expect(signal).toHaveBeenCalledOnce();
  releaseLaunchComplete();
  expect(signal).toHaveBeenCalledOnce();
  expect(holdLaunchComplete()).toBe(false);
});

it("waits for the release when held before the commit, and signals once", () => {
  beginLaunch();
  const signal = vi.fn();
  expect(holdLaunchComplete()).toBe(true);
  expect(holdLaunchComplete()).toBe(true);
  launchCommitted(signal);
  expect(signal).not.toHaveBeenCalled();
  releaseLaunchComplete();
  releaseLaunchComplete();
  expect(signal).toHaveBeenCalledOnce();
});

it("signals at the commit when released before it", () => {
  beginLaunch();
  const signal = vi.fn();
  holdLaunchComplete();
  releaseLaunchComplete();
  expect(signal).not.toHaveBeenCalled();
  launchCommitted(signal);
  expect(signal).toHaveBeenCalledOnce();
});

it("warns when a held launch is never released, and a new launch starts clear", () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  beginLaunch();
  const signal = vi.fn();
  holdLaunchComplete();
  launchCommitted(signal);
  vi.advanceTimersByTime(launchHoldWarningMs);
  expect(signal).not.toHaveBeenCalled();
  expect(warn.mock.calls[0]?.[0]).toMatch(/SplashScreen\.hideAsync\(\)/);
  beginLaunch();
  const next = vi.fn();
  launchCommitted(next);
  expect(next).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(launchHoldWarningMs);
  expect(warn).toHaveBeenCalledOnce();
});

it("shares the hold between the host's copy of this module and the app's", async () => {
  // The SDK host and the app are bundled separately, each with its own copy.
  const copy = "./launchComplete?app-copy";
  const app = (await import(/* @vite-ignore */ copy)) as typeof import("./launchComplete");
  expect(app.holdLaunchComplete).not.toBe(holdLaunchComplete);
  beginLaunch();
  const signal = vi.fn();
  expect(app.holdLaunchComplete()).toBe(true);
  launchCommitted(signal);
  expect(signal).not.toHaveBeenCalled();
  app.releaseLaunchComplete();
  expect(signal).toHaveBeenCalledOnce();
});
