import { expect, it } from "vitest";
import type { CommittedGeometry, GeometryElement } from "../direct/engine.types";
import type { TVFocusScrollTarget } from "./nativeHostContext";
import { scrollAlignments } from "./root/scrollPlans";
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

it("reuses inferred bounds across movement but refreshes the native origin and custom offset", () => {
  let calls = 0;
  const plan = (target: TVFocusScrollTarget) => {
    calls++;
    return focusScrollBounds(target, {});
  };
  const solve = (offset: number, inferred: boolean, start = 310) => {
    const translation = [-offset, 0];
    const layer = {
      rect: { x: 0, y: 0 },
      publishedPlacement: { scrollX: -offset, scrollY: 0 },
      props: {
        layout: {
          scrollTranslation: translation,
          focusScroll: {
            inferred: inferred ? "visibility" : false,
            horizontal: true,
            extents: () => ({ content: 1000, viewport: 300 }),
            plan,
          },
        },
      },
    };
    const node = {
      rect: { x: start, y: 0, width: 80, height: 50 },
      props: {},
      publishedPlacement: { parent: layer },
    };
    const walk = { fields: new Map([[layer, { translation }]]) };
    return scrollAlignments(
      walk as unknown as CommittedGeometry,
      node as unknown as GeometryElement,
    )[0];
  };
  expect(solve(10, true).scrollRange).toMatchObject({ min: -310, max: -90, origin: [-10, 0] });
  expect(solve(100, true).scrollRange).toMatchObject({ min: -310, max: -90, origin: [-100, 0] });
  expect(calls).toBe(1);
  expect(solve(100, true, 340).scrollRange?.max).toBe(-120);
  solve(15, false);
  solve(110, false);
  expect(calls).toBe(4);
});
