import { expect, it } from "vitest";
import { firstFrameMatch } from "./flatListBounds";

type Frame = { offset: number; length: number };
const checks = (edge: number) => [
  (frame: Frame) => frame.offset + frame.length >= edge,
  (frame: Frame) => frame.offset + frame.length > edge,
  (frame: Frame) => frame.offset >= edge,
  (frame: Frame) => frame.offset > edge,
];

it("matches linear inclusive and exclusive bounds with equal edges, gaps and zero lengths", () => {
  let end = 0;
  const frames = Array.from({ length: 4_800 }, (_, index) => {
    const length = [0, 0.25, 0, 1, 0.5][index % 5];
    const offset = end + (index % 7 === 0 ? 0.125 : 0);
    end = offset + length;
    return { offset, length };
  });
  for (const list of [[], frames.slice(0, 48), frames.slice(0, 480), frames]) {
    const points = [0, -Infinity, Infinity, NaN];
    for (let index = 0; index < list.length; index += Math.max(1, Math.floor(list.length / 100))) {
      const { offset, length } = list[index];
      points.push(offset - 0.01, offset, offset + 0.01, offset + length);
    }
    for (const edge of points) {
      for (const matches of checks(edge)) {
        const expected = list.findIndex(matches);
        expect(firstFrameMatch(list, true, matches)).toBe(expected);
      }
    }
  }
  let visits = 0;
  expect(
    firstFrameMatch(frames, true, (frame) => {
      visits++;
      return frame.offset >= frames[4_700].offset;
    }),
  ).toBe(frames.findIndex((frame) => frame.offset >= frames[4_700].offset));
  expect(visits).toBeLessThanOrEqual(13);
});

it("keeps first-match order when tolerated fractional overlap reverses offsets or ends", () => {
  const frames = [
    { offset: 0, length: 0.5 },
    { offset: 0.4, length: 0 },
    { offset: 0.3, length: 0.4 },
    { offset: 0.625, length: 1.25 },
  ];
  for (const edge of [0, 0.3, 0.35, 0.4, 0.45, 0.5, 0.625, 0.7, 1.875, 2]) {
    for (const matches of checks(edge)) {
      expect(firstFrameMatch(frames, false, matches)).toBe(frames.findIndex(matches));
    }
  }
  expect(firstFrameMatch(frames, false, (frame) => frame.offset + frame.length > 0.45)).toBe(0);
});
