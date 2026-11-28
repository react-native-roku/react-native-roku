import { describe, expect, it } from "vitest";
import { PlatformColor, processColor } from "./processColor";

describe("processColor", () => {
  it("returns upstream Android's signed 0xAARRGGBB integers", () => {
    // Values taken from react-native-tvos 0.86.2 processColor on Android.
    expect(processColor("red")).toBe(-65536);
    expect(processColor("#000000")).toBe(-16777216);
    expect(processColor("white")).toBe(-1);
    expect(processColor("#ff0000")).toBe(-65536);
    expect(processColor("#f00")).toBe(-65536);
    expect(processColor("rgba(255, 0, 0, 0.5)")).toBe(-2130771968);
    expect(processColor("rgb(1, 2, 3)")).toBe(-16711165);
    expect(processColor("transparent")).toBe(0);
    expect(processColor("hsl(120, 100%, 50%)")).toBe(-16711936);
    // Numbers are 0xRRGGBBAA going in, as in upstream.
    expect(processColor(0x11223344)).toBe(1141973555);
  });

  it("passes nullish input through and rejects unparseable colors", () => {
    expect(processColor(undefined)).toBeUndefined();
    expect(processColor(null)).toBeNull();
    expect(processColor("not-a-color")).toBeUndefined();
  });

  it("explains that platform colors do not exist on Roku", () => {
    expect(() => PlatformColor("systemRed")).toThrow(/C05_PLATFORM_COLOR.*do not exist/);
    expect(() => processColor({ semantic: ["label"] } as never)).toThrow(/C05_PLATFORM_COLOR/);
  });
});
