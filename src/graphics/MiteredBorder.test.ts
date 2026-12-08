import { expect, it } from "vitest";
import { miteredBorderPixels, needsMiteredBorder } from "./RoundedBorder";

const alpha = (pixels: Uint8Array, width: number, x: number, y: number) =>
  pixels[(y * width + x) * 4 + 3];
const rgb = (pixels: Uint8Array, width: number, x: number, y: number) =>
  Array.from(pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 3));

// The CSS triangle: a zero-size box whose left border is coloured and whose top
// and bottom borders are transparent draws a right-pointing triangle.
const triangle = {
  width: 0,
  height: 0,
  borderTopWidth: 7,
  borderBottomWidth: 7,
  borderLeftWidth: 11,
  borderTopColor: "transparent",
  borderBottomColor: "transparent",
  borderLeftColor: "#818cf8",
};

it("needs mitred corners only where two adjacent visible borders differ in colour", () => {
  expect(needsMiteredBorder(triangle)).toBe(true);
  expect(needsMiteredBorder({ borderWidth: 2, borderColor: "red" })).toBe(false);
  // A single side has no corner to share.
  expect(needsMiteredBorder({ borderBottomWidth: 1, borderBottomColor: "red" })).toBe(false);
  // Opposite sides never meet.
  expect(
    needsMiteredBorder({
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderTopColor: "red",
      borderBottomColor: "blue",
    }),
  ).toBe(false);
  expect(needsMiteredBorder({ borderWidth: 2, borderColor: "red", borderLeftColor: "blue" })).toBe(
    true,
  );
});

it("draws each side as a mitred trapezoid, so a CSS triangle comes out as a triangle", () => {
  const pixels = miteredBorderPixels(triangle, 11, 14);
  // Inside the triangle near its base and at its middle.
  expect(alpha(pixels, 11, 1, 7)).toBe(255);
  expect(alpha(pixels, 11, 8, 7)).toBeGreaterThan(200);
  expect(rgb(pixels, 11, 1, 7)).toEqual([0x81, 0x8c, 0xf8]);
  // Outside it: the corners a rectangle would have filled.
  expect(alpha(pixels, 11, 10, 0)).toBe(0);
  expect(alpha(pixels, 11, 10, 13)).toBe(0);
  expect(alpha(pixels, 11, 9, 2)).toBe(0);
});

it("splits a corner between two coloured sides along the diagonal", () => {
  const style = {
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopColor: "red",
    borderLeftColor: "blue",
  };
  const pixels = miteredBorderPixels(style, 20, 20);
  expect(rgb(pixels, 20, 3, 0)).toEqual([255, 0, 0]);
  expect(rgb(pixels, 20, 0, 3)).toEqual([0, 0, 255]);
  // Content stays clear.
  expect(alpha(pixels, 20, 10, 10)).toBe(0);
});
