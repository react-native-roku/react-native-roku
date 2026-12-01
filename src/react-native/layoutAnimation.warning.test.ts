import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { LayoutAnimation } from "./layoutAnimation";
import { PermissionsAndroid, codegenNativeCommands, codegenNativeComponent } from "./index";

const warnings = developmentWarnings();

describe("LayoutAnimation on Roku", () => {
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
