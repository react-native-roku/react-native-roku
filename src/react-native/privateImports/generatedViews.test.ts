import { expect, it, vi } from "vitest";
import attributes, { colorAttribute } from "./ReactNativeStyleAttributes";
import { dispatchCommand } from "./RendererProxy";

it("normalizes generated color props and leaves font processing to the text host", () => {
  expect(colorAttribute.process("red")).toBe(-65536);
  expect(attributes.color).toBe(colorAttribute);
  expect(attributes.backgroundColor).toBe(colorAttribute);
  expect(attributes.fontFamily).toBe(true);
});

it("routes generated commands through the existing unsupported view manager path", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    vi.stubGlobal("__DEV__", true);
    expect(dispatchCommand(null, "clearText", [])).toBeUndefined();
    expect(warn).toHaveBeenCalledWith("C03_NATIVE_MANAGER", expect.stringContaining("dropped"));
  } finally {
    warn.mockRestore();
    vi.unstubAllGlobals();
  }
});
