import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { installNativeAnimationFrames } from "./nativeTimers";

const warnings = developmentWarnings();
afterEach(() => vi.useRealTimers());

it("keeps running when a portable microtask throws or returns a rejected promise", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("queueMicrotask", undefined);
  installNativeAnimationFrames();
  const order: string[] = [];
  queueMicrotask(() => {
    order.push("throw");
    throw Error("broken microtask");
  });
  queueMicrotask(async () => {
    order.push("reject");
    throw Error("rejected microtask");
  });
  queueMicrotask(() => order.push("next"));
  expect(order).toEqual([]);
  await vi.runAllTimersAsync();
  expect(order).toEqual(["throw", "reject", "next"]);
  expect(vi.getTimerCount()).toBe(0);
  expect(warnings.count("RNR_MICROTASK_CALLBACK")).toBe(1);
});
