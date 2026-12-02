/// <reference types="vite/client" />
import { createElement, type ComponentType } from "react";
import { expect, it } from "vitest";
import { mount } from "../navigation/expoRouterFixture";

const [load] = Object.values(
  import.meta.glob<{ default: ComponentType }>("../../examples/focus-scroll/App.tsx"),
);

it("keeps shelf, grid and variable-height virtualized list targets visible with standard props", async () => {
  const app = await mount(async () => createElement((await load()).default));
  try {
    const offset = (axis: 0 | 1) =>
      -(app.node("viewport")!.children[0].fields.translation as number[])[axis];
    const focus = async (id: string) => {
      expect(app.focusable(id), id).toBe(true);
      app.input.observeFocus(id, true);
      await app.settle();
    };
    await focus("shelf-0");
    await focus("shelf-4");
    expect(offset(0)).toBe(300);
    await app.press("shelf-4");
    expect(app.errors.map((error) => error.message)).toEqual([]);
    expect(app.node("shelf-4")).toBeUndefined();
    await focus("grid-0");
    await focus("grid-1");
    for (const index of [4, 7, 10]) {
      await focus(`grid-${index}`);
      const top = Math.floor(index / 3) * 80 - offset(1);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top + 80).toBeLessThanOrEqual(160);
    }
    expect(offset(1)).toBe(160);
    await app.press("grid-10");
    await focus("list-0");
    expect(app.node("list-79")).toBeUndefined();
    for (let i = 1; i <= 14; i++) {
      await focus(`list-${i}`);
      const top = Math.floor(i / 2) * 120 + (i % 2 ? 50 : 0) - offset(1);
      expect(top).toBeGreaterThanOrEqual(8);
      expect(top + (i % 2 ? 70 : 50)).toBeLessThanOrEqual(132);
    }
    expect(offset(1)).toBe(758);
    expect(app.errors).toEqual([]);
  } finally {
    app.unmount();
  }
});
