import { expect, it } from "vitest";
import { Matrix4, multiply4, scale, translate } from "./skia";

it("constructs row-major Skia matrices with translation in the fourth column", () => {
  const translation = translate(7, -3, 8);
  expect(translation).toEqual([1, 0, 0, 7, 0, 1, 0, -3, 0, 0, 1, 8, 0, 0, 0, 1]);
  expect(multiply4(Matrix4(), translation)).toEqual(translation);
  expect(multiply4(translation, Matrix4())).toEqual(translation);
});

it("keeps multiplication order and preserves a supplied scale pivot", () => {
  const dilation = scale(2, 4, 3);
  expect(multiply4(translate(5, 6), dilation)).toEqual([
    2, 0, 0, 5, 0, 4, 0, 6, 0, 0, 3, 0, 0, 0, 0, 1,
  ]);
  expect(multiply4(dilation, translate(5, 6))).toEqual([
    2, 0, 0, 10, 0, 4, 0, 24, 0, 0, 3, 0, 0, 0, 0, 1,
  ]);
  expect(scale(2, 4, 1, { x: 5, y: 6 })).toEqual([
    2, 0, 0, -5, 0, 4, 0, -18, 0, 0, 1, 0, 0, 0, 0, 1,
  ]);
});
