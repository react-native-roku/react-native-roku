import { expect, it, vi } from "vitest";

it("reuses only identical generated rounded paint in production", async () => {
  vi.stubGlobal("__DEV__", false);
  try {
    const { background } = await import("./primitives");
    const graphics = { effects: true };
    const style = {
      borderRadius: 16,
      backgroundColor: "#234",
      borderWidth: 2,
      borderColor: "#345",
    };
    const paint = background(style, graphics, true)[0];
    expect(background({ ...style, width: 310 }, graphics, true)[0]).toBe(paint);
    expect(background(style, graphics)[0]).not.toBe(paint);
    for (const edit of [
      { borderWidth: 3 },
      { borderColor: "#456" },
      { backgroundColor: "transparent" },
      { borderTopLeftRadius: 9 },
      { borderRightWidth: 4 },
    ]) {
      expect(background({ ...style, ...edit }, graphics, true)[0]).not.toBe(paint);
    }
    style.borderRadius = 12;
    expect(background(style, graphics, true)[0]).not.toBe(paint);
    style.borderRadius = 16;
    expect(background(style, graphics, true)[0]).toBe(paint);
    for (let r = 20; r < 88; r++) background({ ...style, borderRadius: r }, graphics, true);
    const extra = { ...style, borderRadius: 90 };
    expect(background(extra, graphics, true)[0]).not.toBe(background(extra, graphics, true)[0]);
  } finally {
    vi.unstubAllGlobals();
  }
});
