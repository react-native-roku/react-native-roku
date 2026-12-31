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
        for (const table of [false, true])
          for (const direction of ["up", "down", "left", "right"] as const) {
            expect(search(pool, global, direction, table)).toBe(
              directionalFocusTarget(global, direction, pool, (candidate) => candidate !== id),
            );
          }
    }
  });

  it("keeps the opposite answer local to its pool, axis and exact origin", () => {
    const search = preparedSpatialFocus();
    const origin = { x: 0, y: 0, width: 10, height: 10 };
    const pool = [
      ["above", { global: { ...origin, y: -20 } }],
      ["below", { global: { ...origin, y: 20 } }],
      ["right", { global: { ...origin, x: 20 } }],
      ["far", { global: { ...origin, x: 40 } }],
    ] as const;
    expect(search(pool, origin, "up", true)).toBe("above");
    // Explicit overrides can make right the next lookup after up.
    expect(search(pool, origin, "right", true)).toBe("right");
    expect(search(pool, origin, "left", true)).toBeUndefined();
    origin.x = 20;
    expect(search(pool, origin, "right", true)).toBe("far");
    origin.x = 0;
    expect(search(pool, origin, "left", true)).toBeUndefined();
    origin.width = 30;
    expect(search(pool, origin, "right", true)).toBe("far");
    origin.width = 10;
    expect(search(pool, origin, "up", true)).toBe("above");
    expect(search(pool.slice(2), origin, "down", true)).toBeUndefined();
    expect(search(pool, origin, "down", true)).toBe("below");
    // A live key can arrive between table searches.
    expect(search(pool, origin, "left", true)).toBeUndefined();
    expect(search(pool, origin, "down")).toBe("below");
    expect(search(pool, origin, "right", true)).toBe("right");
  });

  it("shifts only the origin against other rows and keys paired answers by displacement", () => {
    const search = preparedSpatialFocus();
    const origin = { x: 30, y: 0, width: 10, height: 10 };
    const node = {
      publishedPlacement: {
        parent: {
          props: { layout: { focusScroll: { horizontal: true } } },
          handle: { nativeRef: { id: 2 } },
        },
      },
    } as unknown as import("./engine.types").GeometryElement;
    const pool = [
      ["same", { global: { ...origin, y: -20 }, node }],
      ["above", { global: { ...origin, y: -25, x: 0 } }],
      ["below", { global: { ...origin, y: 20 } }],
      ["shifted", { global: { ...origin, y: 20, x: 0 } }],
    ] as const;
    const shift = { id: 2, dx: -30 };
    expect(search(pool, origin, "up", true, shift)).toBe("same");
    expect(search(pool, origin, "down", true, shift)).toBe("shifted");
    expect(search(pool, origin, "up", true, { ...shift, id: 3 })).toBe("above");
    expect(search(pool, origin, "down", true, { id: 3, dx: -1 })).toBe("below");
    expect(search(pool, origin, "up", true, shift)).toBe("same");
    expect(search(pool, origin, "down")).toBe("below");
  });

  it("keeps the first tie when the origin's midpoint is between representable values", () => {
    const search = preparedSpatialFocus();
    const y = 2 ** 53;
    const origin = { x: 0, y, width: 10, height: 6 };
    // The offsets from the source midpoint are -1 and +1. Computing
    // y + 3 first would round to y + 4 and incorrectly favor the latter.
    const pool = [
      ["first", { global: { x: 10, y, width: 10, height: 4 } }],
      ["second", { global: { x: 10, y: y + 2, width: 10, height: 4 } }],
    ] as const;
    expect(directionalFocusTarget(origin, "right", pool, () => true)).toBe("first");
    expect(search(pool, origin, "left", true)).toBeUndefined();
    expect(search(pool, origin, "right", true)).toBe("first");
    expect(search(pool, origin, "right")).toBe("first");
  });

  it("scores opposite beams independently and keeps the first tie in each direction", () => {
    const search = preparedSpatialFocus();
    const origin = { x: 0, y: 0, width: 10, height: 10 };
    const pool = [
      ["left", { global: { ...origin, x: -50 } }],
      ["miss", { global: { ...origin, x: -10, y: 10 } }],
      ["upper", { global: { ...origin, x: 20, y: -12 } }],
      ["lower", { global: { ...origin, x: 20, y: 12 } }],
      ["later", { global: { ...origin, x: -50 } }],
    ] as const;
    expect(search(pool, origin, "left", true)).toBe("left");
    expect(search(pool, origin, "right", true)).toBe("upper");
    expect(search(pool, origin, "up", true)).toBe("upper");
    expect(search(pool, origin, "down", true)).toBe("miss");
  });
});
