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

  it("draws platform colors, which do not exist on Roku, as transparent", () => {
    expect(PlatformColor("systemRed")).toBe("transparent");
    expect(processColor({ semantic: ["label"] } as never)).toBeUndefined();
  });

  it("honors only the trailing color fallback when no native token resolves", () => {
    expect(PlatformColor("label", "red", { fallback: "#abc" })).toBe("#abc");
    expect(PlatformColor({ fallback: "blue" }, "label", { fallback: "green" })).toBe("green");
    expect(PlatformColor({ fallback: "blue" })).toBe("blue");
    expect(PlatformColor({ fallback: "blue" }, "label")).toBe("transparent");
    expect(PlatformColor("label", { fallback: "not a color" })).toBe("transparent");
  });
});
