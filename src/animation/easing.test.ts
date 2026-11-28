import { describe, expect, it } from "vitest";
import { Easing } from "./legacyAnimated";

// Reference formulas copied from react-native's Easing.js.
const upstreamBounce = (t: number) => {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) {
    const t2 = t - 1.5 / 2.75;
    return 7.5625 * t2 * t2 + 0.75;
  }
  if (t < 2.5 / 2.75) {
    const t2 = t - 2.25 / 2.75;
    return 7.5625 * t2 * t2 + 0.9375;
  }
  const t2 = t - 2.625 / 2.75;
  return 7.5625 * t2 * t2 + 0.984375;
};
// An independent cubic-bezier solver: 80 bisection steps on x(t).
function referenceBezier(x1: number, y1: number, x2: number, y2: number, x: number) {
  const at = (t: number, a: number, b: number) =>
    3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  let low = 0,
    high = 1;
  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2;
    if (at(mid, x1, x2) < x) low = mid;
    else high = mid;
  }
  return at((low + high) / 2, y1, y2);
}

describe("Easing curves", () => {
  const curves: Array<[string, (t: number) => number, (t: number) => number]> = [
    ["step0", Easing.step0, (t) => (t > 0 ? 1 : 0)],
    ["step1", Easing.step1, (t) => (t >= 1 ? 1 : 0)],
    ["sin", Easing.sin, (t) => 1 - Math.cos((t * Math.PI) / 2)],
    ["circle", Easing.circle, (t) => 1 - Math.sqrt(1 - t * t)],
    ["exp", Easing.exp, (t) => Math.pow(2, 10 * (t - 1))],
    ["poly(3)", Easing.poly(3), (t) => Math.pow(t, 3)],
    ["poly(0.5)", Easing.poly(0.5), (t) => Math.pow(t, 0.5)],
    ["back()", Easing.back(), (t) => t * t * (2.70158 * t - 1.70158)],
    ["back(3)", Easing.back(3), (t) => t * t * (4 * t - 3)],
    [
      "elastic()",
      Easing.elastic(),
      (t) => 1 - Math.pow(Math.cos((t * Math.PI) / 2), 3) * Math.cos(t * Math.PI),
    ],
    [
      "elastic(2)",
      Easing.elastic(2),
      (t) => 1 - Math.pow(Math.cos((t * Math.PI) / 2), 3) * Math.cos(t * 2 * Math.PI),
    ],
    ["bounce", Easing.bounce, upstreamBounce],
  ];
  for (const [name, curve, reference] of curves)
    it(`${name} matches the upstream formula at 0, 0.2, 0.5, 0.8 and 1`, () => {
      for (const t of [0, 0.2, 0.5, 0.8, 1]) expect(curve(t)).toBeCloseTo(reference(t), 10);
    });

  it("has the documented endpoint and midpoint values", () => {
    expect(Easing.step0(0)).toBe(0);
    expect(Easing.step0(0.0001)).toBe(1);
    expect(Easing.step1(0.9999)).toBe(0);
    expect(Easing.step1(1)).toBe(1);
    expect(Easing.sin(1)).toBeCloseTo(1, 12);
    expect(Easing.sin(0.5)).toBeCloseTo(1 - Math.SQRT1_2, 12);
    expect(Easing.circle(0)).toBe(0);
    expect(Easing.circle(1)).toBe(1);
    // Upstream's exp starts slightly above zero.
    expect(Easing.exp(0)).toBeCloseTo(1 / 1024, 12);
    expect(Easing.exp(1)).toBe(1);
    expect(Easing.back()(0)).toBeCloseTo(0, 12);
    expect(Easing.back()(1)).toBeCloseTo(1, 12);
    expect(Easing.back()(0.2)).toBeLessThan(0);
    expect(Easing.bounce(0)).toBe(0);
    expect(Easing.bounce(1)).toBeCloseTo(1, 12);
    expect(Easing.elastic()(0)).toBeCloseTo(0, 12);
    expect(Easing.elastic()(1)).toBeCloseTo(1, 12);
    expect(Easing.poly(2)(0.5)).toBe(0.25);
  });

  it("composes in, out and inOut like upstream", () => {
    const out = Easing.out(Easing.bounce),
      inOut = Easing.inOut(Easing.back());
    expect(out(0.3)).toBeCloseTo(1 - upstreamBounce(0.7), 12);
    expect(Easing.in(Easing.quad)(0.5)).toBe(0.25);
    expect(inOut(0.25)).toBeCloseTo(Easing.back()(0.5) / 2, 12);
    expect(inOut(0.75)).toBeCloseTo(1 - Easing.back()(0.5) / 2, 12);
  });

  it("builds bezier curves, with ease being bezier(0.42, 0, 1, 1)", () => {
    for (const [x1, y1, x2, y2] of [
      [0.42, 0, 1, 1],
      [0.25, 0.1, 0.25, 1],
      [0.17, 0.67, 0.83, 0.67],
    ] as const) {
      const curve = Easing.bezier(x1, y1, x2, y2);
      expect(curve(0)).toBe(0);
      expect(curve(1)).toBe(1);
      for (const t of [0.1, 0.5, 0.9])
        expect(curve(t)).toBeCloseTo(referenceBezier(x1, y1, x2, y2, t), 5);
    }
    for (const t of [0, 0.25, 0.5, 0.75, 1])
      expect(Easing.ease(t)).toBeCloseTo(referenceBezier(0.42, 0, 1, 1, t), 5);
    expect(Easing.ease(0.5)).toBeLessThan(0.5);
    expect(() => Easing.bezier(1.5, 0, 0, 1)).toThrow(/C06_EASING/);
  });
});
