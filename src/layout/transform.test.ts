import type { SceneFields } from "../scene/sceneGraph.types";
import { describe, expect, it } from "vitest";
import { sceneTransform, transformOrigin } from "./transform";
import {
  affineBounds,
  identityAffine,
  multiplyAffine,
  sceneAffine,
  sceneWorld,
  type Affine,
} from "./affine";

const rect = { x: 30, y: 40, width: 100, height: 60 };
describe("ordered native transforms", () => {
  it("matches the matrix path for uniform focus scales and custom pivots", () => {
    for (const scale of [1, 1.06, 0.3, 0.001, 1e-13, 0, -1]) {
      let reads = 0;
      const result = sceneTransform(
        [
          {
            get scale() {
              reads++;
              return scale;
            },
          },
        ],
        rect,
        [15, "25%"],
      );
      expect(reads).toBe(1);
      expect(result).toEqual(sceneTransform([{ scale }, { translateX: 0 }], rect, [15, "25%"]));
    }
  });

  it("keeps a left-anchored timeline progress fill stable while scaling", () => {
    const fields = sceneTransform([{ scaleX: 0.25 }], rect, "left center");
    expect(fields.scaleRotateCenter).toEqual([0, 30]);
    expect(affineBounds(sceneAffine(fields), rect.width, rect.height)).toEqual({
      x: 30,
      y: 40,
      width: 25,
      height: 60,
    });
    expect(transformOrigin(["25%", 12, 0], 200, 100)).toEqual([50, 12]);
    expect(transformOrigin("top right", 200, 100)).toEqual([200, 0]);
    expect(transformOrigin("bottom", 200, 100)).toEqual([100, 100]);
    // A depth is ignored, and a coordinate Roku cannot read is the center of its axis.
    expect(transformOrigin([0, 0, 1], 100, 100)).toEqual([0, 0]);
    expect(transformOrigin("left left", 100, 100)).toEqual([0, 50]);
  });
  it("preserves the distinction between translation before and after scaling", () => {
    expect(sceneTransform([{ translateX: 10 }, { scale: 2 }], rect).translation).toEqual([40, 40]);
    expect(sceneTransform([{ scale: 2 }, { translateX: 10 }], rect).translation).toEqual([50, 40]);
  });
  it("rotates translations in their actual array order and uses the RN center", () => {
    const fields = sceneTransform([{ rotate: "90deg" }, { translateX: 10 }], rect);
    expect((fields.translation as number[])[0]).toBeCloseTo(30);
    expect((fields.translation as number[])[1]).toBeCloseTo(50);
    expect(fields.rotation).toBeCloseTo(-Math.PI / 2);
    expect(fields.scaleRotateCenter).toEqual([50, 30]);
    const bounds = affineBounds(sceneAffine(fields), rect.width, rect.height);
    expect(bounds.x).toBeCloseTo(50);
    expect(bounds.y).toBeCloseTo(30);
    expect(bounds.width).toBeCloseTo(60);
    expect(bounds.height).toBeCloseTo(100);
  });
  it("preserves reflection and singular scaling", () => {
    expect(sceneTransform([{ scaleY: -2 }], rect).scale).toEqual([1, -2]);
    expect(sceneTransform([{ scale: 0 }], rect).scale).toEqual([0, 0]);
    expect(sceneTransform([{ scaleX: 0 }], rect).scale).toEqual([0, 1]);
  });
  it("draws shear without the skew and skips operations Roku cannot draw", () => {
    expect(() => sceneTransform([{ scaleX: 2 }, { rotate: "45deg" }], rect)).not.toThrow();
    // An operation that cannot be drawn is left out; the others still apply.
    const plain = sceneTransform([{ scale: 2 }], rect);
    expect(sceneTransform([{ translateX: Infinity }, { scale: 2 }], rect)).toEqual(plain);
    expect(sceneTransform([{ rotateX: "30deg" }, { scale: 2 }], rect)).toEqual(plain);
    expect(sceneTransform([{ rotate: "..deg" }, { scale: 2 }], rect)).toEqual(plain);
    expect(sceneTransform("rotate(10deg)", rect)).toEqual(sceneTransform([], rect));
  });
});

it("composes a translated child beneath rotated or scaled ancestors and preserves subpixel bounds", () => {
  const parents: Affine[] = [identityAffine, [0, 1, -1, 0, 30, 50], [-2, 0, 0.5, 2, -3, 4]];
  for (const parent of parents) {
    expect(sceneWorld(parent, {})).toBe(parent);
    const shapes: SceneFields[] = [
      { translation: [4.25, -2.5] },
      { translation: [1, 2], rotation: 0.5, scale: [1.5, 2] },
    ];
    for (const fields of shapes) {
      expect(sceneWorld(parent, fields)).toEqual(multiplyAffine(parent, sceneAffine(fields)));
    }
  }
  const translated = sceneWorld(identityAffine, { translation: [0.1, -2.25] });
  expect(affineBounds(translated, 3.5, 4)).toEqual({ x: 0.1, y: -2.25, width: 3.5, height: 4 });
});

it("resolves percentage translation against the measured size of each axis", () => {
  const card = { x: 30, y: 40, width: 120, height: 80 };
  expect(
    sceneTransform([{ translateX: "12.5%" }, { translateY: "-25%" }], card).translation,
  ).toEqual([45, 20]);
});

it("bounds reflected and rotated rectangles from all four transformed corners", () => {
  const matrices: Affine[] = [
    [0, -1, 1, 0, 0.25, -0.75],
    [-0.7, 0.3, -0.2, 1.4, -14, 3],
    [1.2, -0.6, -0.45, -1, 30.1, 12.5],
  ];
  for (const matrix of matrices) {
    const [a, b, c, d, tx, ty] = matrix;
    for (const [w, h] of [
      [13.25, 8.5],
      [0, 1],
      [9, 0],
    ]) {
      const xs = [tx, a * w + tx, a * w + c * h + tx, c * h + tx];
      const ys = [ty, b * w + ty, b * w + d * h + ty, d * h + ty];
      const x = Math.min(...xs),
        y = Math.min(...ys);
      expect(affineBounds(matrix, w, h)).toEqual({
        x,
        y,
        width: Math.max(...xs) - x,
        height: Math.max(...ys) - y,
      });
    }
  }
});
