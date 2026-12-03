import { expect, it, vi } from "vitest";
import { fitSystemLabels } from "./systemLabel";

it("fits every line of a system Label while preserving its clip, pivot and line advance", async () => {
  const fields = {
    width: 160,
    height: 45,
    scale: [0.5, 0.5],
    translation: [2, 1],
    scaleRotateCenter: [12, 8],
    clippingRect: [0, 0, 160, 45],
    lineSpacing: -2,
  };
  await fitSystemLabels(
    [{ fields, font: "font:SmallSystemFont", text: "One line\nA wider line", lineHeight: 24 }],
    async (labels) => {
      expect(labels[0].text).toContain("\n");
      return [{ width: 320, height: 36 }];
    },
  );
  expect(fields.scale).toEqual([0.25, 0.25]);
  expect(fields.clippingRect).toEqual([0, 0, 320, 90]);
  expect(fields.width).toBe(320);
  expect(fields.translation).toEqual([-10, -7]);
  expect(fields.scaleRotateCenter).toEqual([24, 16]);
  expect((36 + fields.lineSpacing) * 0.5).toBe(22);
  expect(36 * 2 + fields.lineSpacing).toBeLessThanOrEqual(fields.height);
});

it("keeps the original Label when native measurement fails", async () => {
  const fields = { width: 200, height: 48, scale: [1, 1] };
  const measure = vi.fn(async () => {
    throw Error("retired");
  });
  await fitSystemLabels(
    [{ fields, font: "font:SmallSystemFont", text: "A label", lineHeight: 18 }],
    measure,
  );
  expect(fields).toEqual({ width: 200, height: 48, scale: [1, 1] });
});
