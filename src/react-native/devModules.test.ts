import { describe, expect, it, vi } from "vitest";
import { DevMenu, DevSettings, Systrace } from "./devModules";
import { LayoutAnimation } from "./layoutAnimation";

describe("DevMenu, DevSettings and Systrace", () => {
  it("accept every call, do nothing and run no handler", () => {
    const handler = vi.fn();
    expect(DevMenu.show()).toBeUndefined();
    expect(DevSettings.addMenuItem("Reset", handler)).toBeUndefined();
    expect(DevSettings.onFastRefresh()).toBeUndefined();
    expect(DevSettings.reload("because")).toBeUndefined();
    expect(handler).not.toHaveBeenCalled();
  });

  it("Systrace is never enabled and hands out increasing async cookies", () => {
    expect(Systrace.isEnabled()).toBe(false);
    Systrace.setEnabled(true);
    expect(Systrace.isEnabled()).toBe(false);
    expect(Systrace.beginEvent("work")).toBeUndefined();
    expect(Systrace.endEvent()).toBeUndefined();
    expect(Systrace.counterEvent("count", 3)).toBeUndefined();
    const first = Systrace.beginAsyncEvent("load"),
      second = Systrace.beginAsyncEvent("load");
    expect(second).toBe(first + 1);
    expect(Systrace.endAsyncEvent("load", first)).toBeUndefined();
  });
});

describe("LayoutAnimation", () => {
  it("has React Native's presets, types, properties and create shape", () => {
    expect(LayoutAnimation.Types.easeInEaseOut).toBe("easeInEaseOut");
    expect(Object.keys(LayoutAnimation.Types)).toEqual([
      "spring",
      "linear",
      "easeInEaseOut",
      "easeIn",
      "easeOut",
      "keyboard",
    ]);
    expect(Object.keys(LayoutAnimation.Properties)).toEqual([
      "opacity",
      "scaleX",
      "scaleY",
      "scaleXY",
    ]);
    expect(LayoutAnimation.create(250, "linear", "scaleXY")).toEqual({
      duration: 250,
      create: { type: "linear", property: "scaleXY" },
      update: { type: "linear" },
      delete: { type: "linear", property: "scaleXY" },
    });
    expect(LayoutAnimation.Presets.easeInEaseOut).toEqual({
      duration: 300,
      create: { type: "easeInEaseOut", property: "opacity" },
      update: { type: "easeInEaseOut" },
      delete: { type: "easeInEaseOut", property: "opacity" },
    });
    expect(LayoutAnimation.Presets.linear.duration).toBe(500);
    expect(LayoutAnimation.Presets.spring.update).toEqual({ type: "spring", springDamping: 0.4 });
  });

  it("calls the end callback asynchronously and never throws", async () => {
    const ended = vi.fn(),
      failed = vi.fn();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.spring, ended, failed);
    expect(ended).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(ended).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
    for (const name of ["easeInEaseOut", "linear", "spring"] as const) {
      const done = vi.fn();
      LayoutAnimation[name](done);
      expect(done).not.toHaveBeenCalled();
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(done).toHaveBeenCalledTimes(1);
    }
    expect(() => {
      LayoutAnimation.configureNext({ duration: 100 });
      LayoutAnimation.easeInEaseOut();
      LayoutAnimation.setEnabled(false);
      LayoutAnimation.checkConfig({ duration: 1 }, "x");
    }).not.toThrow();
  });
});
