import { describe, expect, it, vi } from "vitest";
import { directionalFocusTarget } from "../react-native/directionalFocus";
import type { LayoutRect } from "../layout/flexLayout";
import { preparedSpatialFocus } from "./spatialFocus";

describe("prepared native focus directions", () => {
  it("projects and reuses focus bounds without WeakRef or FinalizationRegistry", () => {
    vi.stubGlobal("WeakRef", undefined);
    vi.stubGlobal("FinalizationRegistry", undefined);
    try {
      const search = preparedSpatialFocus();
      const origin = { x: 0, y: 0, width: 10, height: 10 };
      const pool = [["right", { global: { ...origin, x: 20 } }]] as const;
      expect(search(pool, origin, "right")).toBe("right");
      expect(search(pool, origin, "left")).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("matches the live search on beams, overlaps, ties, invalid boxes and changed candidate sets", () => {
    const search = preparedSpatialFocus();
    let seed = 54;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % 20;
    };
    const origin = { x: 0, y: 0, width: 10, height: 9 };
    for (let generation = 0; generation < 35; generation++) {
      const pool: [string, { global: LayoutRect }][] = [
        ["origin", { global: origin }],
        ["zero", { global: { x: -10, y: 0, width: 0, height: 9 } }],
        ["infinite", { global: { x: Infinity, y: 4, width: 10, height: 10 } }],
        ["first", { global: { x: -20, y: 0, width: 10, height: 9 } }],
        ["equal", { global: { x: -20, y: 0, width: 10, height: 9 } }],
      ];
      for (let i = 0; i < 20; i++)
        pool.push([
          String(i),
          {
            global: {
              x: random() * 2 - 20,
              y: random() * 2 - 20,
              width: random() + 1,
              height: random() + 1,
            },
          },
        ]);
      for (const [id, { global }] of pool)
        for (const direction of ["up", "down", "left", "right"] as const) {
          expect(search(pool, global, direction)).toBe(
            directionalFocusTarget(global, direction, pool, (candidate) => candidate !== id),
          );
        }
    }
  });
});
