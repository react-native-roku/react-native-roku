import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { InteractionManager as manager } from "./interactionManager";
afterEach(() => vi.useRealTimers());
const warnings = developmentWarnings();
it("defers work through interaction leases, awaits nested async work and cancels retired work", async () => {
  vi.useFakeTimers();
  const handle = manager.createInteractionHandle(),
    events: string[] = [];
  const first = manager.runAfterInteractions({
    gen: async () => {
      events.push("start");
      await Promise.resolve();
      events.push("finish");
    },
  });
  const cancelled = manager.runAfterInteractions(() => events.push("cancelled"));
  const last = manager.runAfterInteractions(() => events.push("last"));
  cancelled.cancel();
  await vi.runAllTimersAsync();
  expect(events).toEqual([]);
  manager.clearInteractionHandle(handle);
  await vi.runAllTimersAsync();
  await first;
  await last;
  expect(events).toEqual(["start", "finish", "last"]);
  expect(vi.getTimerCount()).toBe(0);
});

it("awaits async function tasks, reports rejection and continues the queue", async () => {
  vi.useFakeTimers();
  const failure = new Error("offline");
  let finish!: () => void;
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const task = manager.runAfterInteractions(async () => {
    await ready;
    throw failure;
  });
  const delivered = vi.fn();
  task.done(undefined, delivered);
  const result = Promise.resolve(task).catch((error: unknown) => error);
  manager.runAfterInteractions(async () => Promise.reject(failure)).done();
  manager.runAfterInteractions(async () => Promise.reject(failure));
  const later = vi.fn();
  const next = manager.runAfterInteractions(later);
  await vi.runAllTimersAsync();
  expect(later).not.toHaveBeenCalled();
  finish();
  await next;
  expect(await result).toBe(failure);
  expect(delivered).toHaveBeenCalledExactlyOnceWith(failure);
  expect(later).toHaveBeenCalledOnce();
  expect(warnings.count("RNR_INTERACTION_TASK")).toBe(1);
});

it("keeps interaction handles and deferred work live when lifecycle observers fail", async () => {
  vi.useFakeTimers();
  const order: string[] = [];
  const observers = [
    manager.addListener("interactionStart", () => {
      order.push("start threw");
      throw Error("start observer threw");
    }),
    manager.addListener("interactionStart", async () => {
      order.push("start rejected");
      throw Error("start observer rejected");
    }),
    manager.addListener("interactionStart", () => order.push("start")),
    manager.addListener("interactionComplete", () => {
      order.push("complete threw");
      throw Error("complete observer threw");
    }),
    manager.addListener("interactionComplete", () => order.push("complete")),
  ];
  let handle: number | undefined;
  try {
    handle = manager.createInteractionHandle();
    const work = manager.runAfterInteractions(() => order.push("work"));
    await vi.runAllTimersAsync();
    expect(order).toEqual(["start threw", "start rejected", "start"]);
    manager.clearInteractionHandle(handle);
    handle = undefined;
    await vi.runAllTimersAsync();
    await work;
    expect(order).toEqual([
      "start threw",
      "start rejected",
      "start",
      "complete threw",
      "complete",
      "work",
    ]);
    expect(warnings.count("RNR_INTERACTION_LISTENER")).toBe(1);
  } finally {
    for (const observer of observers) observer.remove();
    if (handle !== undefined) manager.clearInteractionHandle(handle);
    await vi.runAllTimersAsync();
  }
});
