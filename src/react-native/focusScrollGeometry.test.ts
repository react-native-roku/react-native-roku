import { expect, it } from "vitest";
import { focusScrollBounds } from "./focusScrollGeometry";

const card = { horizontal: true, start: 310, size: 80, viewport: 300, content: 1000, offset: 0 };

it("keeps an entire measured target inside the unobscured viewport with the smallest move", () => {
  expect(focusScrollBounds(card, {})).toEqual([90, 310]);
  expect(focusScrollBounds(card, { contentInset: { left: 20, right: 30 } })).toEqual([120, 290]);
  expect(
    focusScrollBounds({ ...card, horizontal: false }, { contentInset: { top: 20, bottom: 30 } }),
  ).toEqual([120, 290]);
  expect(focusScrollBounds({ ...card, size: 400 }, { contentInset: { left: 20 } })).toEqual([
    290, 290,
  ]);
  expect(focusScrollBounds({ ...card, start: 950 }, {})).toEqual([700, 700]);
});

it("snaps uniform cells and padded poster offsets without hiding any part of the focused card", () => {
  expect(focusScrollBounds(card, { snapToInterval: 100 })).toEqual([300, 300]);
  expect(focusScrollBounds(card, { snapToInterval: 100, snapToAlignment: "center" })).toEqual([
    200, 200,
  ]);
  expect(focusScrollBounds(card, { snapToInterval: 100, snapToAlignment: "end" })).toEqual([
    100, 100,
  ]);
  expect(focusScrollBounds(card, { snapToInterval: 60, snapToAlignment: "center" })).toEqual([
    180, 180,
  ]);
  expect(
    focusScrollBounds(card, { snapToOffsets: [NaN, 210, 0, 290, 150], snapToAlignment: "center" }),
  ).toEqual([210, 210]);
  expect(focusScrollBounds(card, { snapToInterval: Infinity, snapToOffsets: [NaN] })).toEqual([
    90, 310,
  ]);
});
