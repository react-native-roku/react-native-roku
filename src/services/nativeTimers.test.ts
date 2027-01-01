import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { commitTimers, installNativeAnimationFrames } from "./nativeTimers";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const warnings = developmentWarnings();

it("settles every promise and rejects iterator failures when Hermes lacks allSettled", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(Promise, "allSettled")!;
  Object.defineProperty(Promise, "allSettled", {
    configurable: true,
    writable: true,
    value: undefined,
  });
  try {
    installNativeAnimationFrames();
    expect(await Promise.allSettled([1, Promise.resolve(2), Promise.reject("offline")])).toEqual([
      { status: "fulfilled", value: 1 },
      { status: "fulfilled", value: 2 },
      { status: "rejected", reason: "offline" },
    ]);
    const invalid = {
      [Symbol.iterator]() {
        throw Error("invalid iterator");
      },
    };
    await expect(Promise.allSettled(invalid as unknown as Iterable<unknown>)).rejects.toThrow(
      "invalid iterator",
    );
  } finally {
    Object.defineProperty(Promise, "allSettled", descriptor);
  }
});

it("normalizes optional timer disposal for strict Hermes bindings without wrapping repeatedly", () => {
  const handles: unknown[] = [];
  const strict = (handle: unknown) => {
    if (typeof handle !== "number") throw new TypeError("Numeric timer expected");
    handles.push(handle);
  };
  vi.stubGlobal("clearTimeout", strict);
  vi.stubGlobal("clearInterval", strict);
  installNativeAnimationFrames();
  const first = globalThis.clearTimeout;
  clearTimeout(undefined);
  clearInterval(undefined);
  clearTimeout(12);
  clearInterval(13);
  installNativeAnimationFrames();
  expect(globalThis.clearTimeout).toBe(first);
  expect(handles).toEqual([12, 13]);
});
it("supplies missing interval/microtask APIs and cancels an interval from inside its callback", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("setInterval", undefined);
  vi.stubGlobal("clearInterval", undefined);
  vi.stubGlobal("queueMicrotask", undefined);
  vi.stubGlobal("performance", undefined);
  installNativeAnimationFrames();
  const order: string[] = [];
  queueMicrotask(() => order.push("microtask"));
  order.push("sync");
  await Promise.resolve();
  expect(order).toEqual(["sync", "microtask"]);
  let ticks = 0;
  const interval = setInterval(() => {
    if (++ticks === 3) clearTimeout(interval);
  }, 10);
  await vi.advanceTimersByTimeAsync(100);
  expect(ticks).toBe(3);
  expect(vi.getTimerCount()).toBe(0);
  expect(performance.now()).toBe(100);
});

it("supplies setImmediate and clearImmediate, as React Native does, and clears an optional handle", () => {
  vi.useFakeTimers();
  vi.stubGlobal("setImmediate", undefined);
  vi.stubGlobal("clearImmediate", undefined);
  installNativeAnimationFrames();
  const order: unknown[] = [];
  setImmediate((a: unknown, b: unknown) => order.push(a, b), "x", "y");
  const cleared = setImmediate(() => order.push("cleared"));
  clearImmediate(cleared);
  clearImmediate(undefined);
  expect(order).toEqual([]);
  vi.runAllTimers();
  expect(order).toEqual(["x", "y"]);
  expect(() => setImmediate(undefined as never)).toThrow("callback");
});

it("runs fallback idle work on a later turn, with a bounded budget and cancellation", () => {
  vi.useFakeTimers();
  vi.stubGlobal("requestIdleCallback", undefined);
  vi.stubGlobal("cancelIdleCallback", undefined);
  installNativeAnimationFrames();
  const ordinary = vi.fn();
  const expired = vi.fn();
  const cancelled = vi.fn();
  requestIdleCallback(ordinary, { timeout: 100 });
  requestIdleCallback(expired, { timeout: 0 });
  cancelIdleCallback(requestIdleCallback(cancelled));
  expect(ordinary).not.toHaveBeenCalled();
  vi.runAllTimers();
  const normalDeadline = ordinary.mock.calls[0][0] as IdleDeadline;
  expect(normalDeadline.didTimeout).toBe(false);
  expect(normalDeadline.timeRemaining()).toBeGreaterThan(0);
  expect(normalDeadline.timeRemaining()).toBeLessThanOrEqual(4);
  vi.advanceTimersByTime(5);
  expect(normalDeadline.timeRemaining()).toBe(0);
  const expiredDeadline = expired.mock.calls[0][0] as IdleDeadline;
  expect(expiredDeadline.didTimeout).toBe(true);
  expect(expiredDeadline.timeRemaining()).toBe(0);
  expect(cancelled).not.toHaveBeenCalled();
  expect(warnings.count("RNR_IDLE_CALLBACK")).toBe(1);
});

it("preserves the host's own idle callback pair", () => {
  const request = vi.fn();
  const cancel = vi.fn();
  vi.stubGlobal("requestIdleCallback", request);
  vi.stubGlobal("cancelIdleCallback", cancel);
  installNativeAnimationFrames();
  expect(globalThis.requestIdleCallback).toBe(request);
  expect(globalThis.cancelIdleCallback).toBe(cancel);
  expect(warnings.count("RNR_IDLE_CALLBACK")).toBe(0);
});

it("keeps repeat cleanup of fallback interval handles within the fallback owner", () => {
  const clear = vi.fn((handle: number) => {
    if (handle < 0) throw Error("firmware does not own fallback timer IDs");
  });
  vi.stubGlobal("setInterval", undefined);
  vi.stubGlobal("setTimeout", () => 101);
  vi.stubGlobal("clearTimeout", clear);
  vi.stubGlobal("clearInterval", clear);
  installNativeAnimationFrames();
  const handle = setInterval(() => undefined, 10);
  clearTimeout(handle);
  expect(() => clearTimeout(handle)).not.toThrow();
  expect(() => clearInterval(handle)).not.toThrow();
  expect(clear).toHaveBeenCalledExactlyOnceWith(101);
});

it("retires a fallback interval when the timer rejects rearming and keeps future intervals available", () => {
  const pending: Array<() => void> = [];
  let refusing = false;
  let nativeId = 100;
  const failure = Error("Roku timer could not schedule another turn");
  vi.stubGlobal("setInterval", undefined);
  vi.stubGlobal("setTimeout", (callback: () => void) => {
    pending.push(callback);
    if (refusing) throw failure;
    return ++nativeId;
  });
  vi.stubGlobal("clearTimeout", () => {});
  installNativeAnimationFrames();

  const tick = vi.fn();
  const interval = setInterval(tick, 1);
  refusing = true;
  expect(() => pending.shift()!()).not.toThrow();
  expect(tick).toHaveBeenCalledOnce();
  expect(warnings.count("RNR_INTERVAL_SCHEDULER")).toBe(1);
  pending.shift()!();
  expect(tick).toHaveBeenCalledOnce();
  clearInterval(interval);

  expect(() => setInterval(tick, 1)).toThrow(failure);
  pending.shift()!();
  expect(tick).toHaveBeenCalledOnce();

  refusing = false;
  const later = setInterval(() => {
    tick();
    clearInterval(later);
  }, 1);
  pending.shift()!();
  expect(tick).toHaveBeenCalledTimes(2);
  expect(pending).toEqual([]);
});

it("passes a numeric zero for omitted timeout delays on strict native hosts", () => {
  const schedule = vi.fn(
    (callback: (...args: unknown[]) => void, delay: number, ...args: unknown[]) => {
      if (typeof delay !== "number") throw new TypeError("Numeric delay expected");
      return pending.push(() => callback(...args));
    },
  );
  const pending: (() => void)[] = [];
  const cancel = vi.fn();
  vi.stubGlobal("setTimeout", schedule);
  vi.stubGlobal("clearTimeout", cancel);
  installNativeAnimationFrames();
  const installed = globalThis.setTimeout;
  installNativeAnimationFrames();
  expect(globalThis.setTimeout).toBe(installed);
  const callback = vi.fn();
  const payload = { value: 3 };
  const handle = setTimeout(callback);
  expect(handle).toBe(1);
  clearTimeout(handle);
  expect(cancel).toHaveBeenCalledWith(1);
  setTimeout(callback, undefined, payload, undefined, "last");
  setTimeout(callback, 25, 42);
  expect(schedule.mock.calls).toEqual([
    [callback, 0],
    [callback, 0, payload, undefined, "last"],
    [callback, 25, 42],
  ]);
  expect(callback).not.toHaveBeenCalled();
  pending[1]!();
  expect(callback).toHaveBeenCalledWith(payload, undefined, "last");
});

it("gives the first foreground response a checkpoint when the SDK delivers timers together", async () => {
  const pending: (() => void)[] = [];
  const cancel = vi.fn();
  vi.stubGlobal(
    "setTimeout",
    (callback: (...args: unknown[]) => void, _delay: number, ...args: unknown[]) =>
      pending.push(() => callback(...args)),
  );
  vi.stubGlobal("clearTimeout", cancel);
  vi.stubGlobal("clearInterval", cancel);
  installNativeAnimationFrames();
  const log: string[] = [];
  const old = commitTimers.current;
  const group = { active: false };
  try {
    commitTimers.current = group;
    setTimeout(() => {
      log.push("first");
      void Promise.resolve().then(() => {
        log.push("response");
        clearTimeout(canceled);
      });
    }, 10);
    setTimeout(() => log.push("same"), 10);
    const canceled = setTimeout(() => log.push("canceled"), 20);
    setTimeout((name: string) => log.push(name), 30, "later");
    setTimeout(() => log.push("next turn"), 40);
    group.active = true;
  } finally {
    commitTimers.current = old;
  }
  for (const task of pending.slice(0, 4)) task();
  expect(log).toEqual(["first", "same"]);
  await Promise.resolve();
  expect(log).toEqual(["first", "same", "response", "later"]);
  pending[4]!();
  expect(log.at(-1)).toBe("next turn");
  expect(cancel).not.toHaveBeenCalled();
});
