import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { LayoutAnimation } from "./layoutAnimation";
import { PermissionsAndroid, codegenNativeCommands, codegenNativeComponent } from "./index";

const warnings = developmentWarnings();

describe("LayoutAnimation on Roku", () => {
  it("keeps later completion callbacks scheduled after a throw or rejection", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const failed = vi.fn();
    const later = vi.fn();
    try {
      LayoutAnimation.configureNext(
        { duration: 10 },
        () => {
          throw new Error("animation completion threw");
        },
        failed,
      );
      LayoutAnimation.easeInEaseOut(async () => {
        throw new Error("animation completion rejected");
      });
      LayoutAnimation.linear(later);
      expect(later).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(0);
      expect(later).toHaveBeenCalledTimes(1);
      expect(failed).not.toHaveBeenCalled();
      expect(warnings.count("C32_PLATFORM_API")).toBe(1);
      expect(warnings.count("C32_LAYOUT_ANIMATION_CALLBACK")).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("applies the next layout at once and says so once in development", async () => {
    const ended = vi.fn();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut, ended);
    LayoutAnimation.configureNext({ duration: 10 });
    LayoutAnimation.easeInEaseOut();
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    expect(warnings.all()[0]).toMatch(/LayoutAnimation does not animate on Roku/);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("completes once asynchronously if the native timer throws after enqueueing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const schedule = globalThis.setTimeout;
    const timer = vi.spyOn(globalThis, "setTimeout").mockImplementationOnce((callback, delay) => {
      schedule(callback, delay);
      throw Error("native layout timer refused");
    });
    const complete = vi.fn();
    try {
      LayoutAnimation.linear(complete);
      expect(complete).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(complete).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(complete).toHaveBeenCalledTimes(1);
      expect(warnings.count("C32_PLATFORM_API")).toBe(1);
    } finally {
      timer.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe("public exports that libraries import from react-native", () => {
  it("PermissionsAndroid denies everything with one warning", async () => {
    expect(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA)).toBe(false);
    expect(await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)).toBe(
      PermissionsAndroid.RESULTS.DENIED,
    );
    expect(
      await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.CAMERA]),
    ).toEqual({});
    expect(warnings.count("C32_PLATFORM_API")).toBe(1);
  });
  it("codegenNativeCommands drops each command and codegenNativeComponent is a component", () => {
    const commands = codegenNativeCommands<{ setPage(view: unknown, page: number): void }>({
      supportedCommands: ["setPage"],
    });
    expect(() => commands.setPage({}, 1)).not.toThrow();
    expect(typeof codegenNativeComponent("RNCViewPager")).toBe("object");
  });
});
