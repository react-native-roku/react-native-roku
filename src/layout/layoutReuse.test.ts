import { expect, it } from "vitest";
import { sameFieldBag } from "../renderer/hostPropsEquality";
import { captureStyle, sameStyle } from "./layoutReuse";

it("detects removed entries in an in-place transform and holes on either side of a field comparison", () => {
  const transform = [{ scale: 2 }];
  const style = { transform };
  const ignored = new Set<string>();
  const snapshot = captureStyle(style, ignored)!;
  expect(sameStyle(style, snapshot, ignored)).toBe(true);
  Reflect.deleteProperty(transform, 0);
  expect(sameStyle(style, snapshot, ignored)).toBe(false);
  const sparse = { translation: new Array<number>(2) };
  const dense = { translation: [1, 2] };
  expect(sameFieldBag(sparse, dense, () => false)).toBe(false);
  expect(sameFieldBag(dense, sparse, () => false)).toBe(false);
});

it("keeps own scalar values, nested copies and ignored fields distinct", () => {
  const nested = { scale: 1 };
  const style = { width: -0, height: NaN, opacity: 1, transform: [nested], color: undefined };
  const ignored = new Set<string>();
  const snapshot = captureStyle(style, ignored)!;
  expect(sameStyle({ ...style }, snapshot, ignored)).toBe(true);
  expect(sameStyle({ ...style, width: 0 }, snapshot, ignored)).toBe(false);
  expect(sameStyle({ ...style, height: null }, snapshot, ignored)).toBe(false);
  expect(sameStyle({ ...style, opacity: 0 }, snapshot, new Set(["opacity"]))).toBe(true);
  Reflect.deleteProperty(style, "color");
  expect(sameStyle(style, snapshot, ignored)).toBe(false);
  style.color = undefined;
  nested.scale = 3;
  expect(sameStyle(style, snapshot, ignored)).toBe(false);
  for (const value of [Symbol(), 1n, () => 1, new Date()])
    expect(captureStyle({ custom: value }, ignored)).toBeUndefined();
});
