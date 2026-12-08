import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { textRasterSpec } from "./textRasterGeometry";
import type { TextRasterRequest } from "./textRaster.types";

const warnings = developmentWarnings();
const request = (width: number, height: number): TextRasterRequest => ({
  width,
  height,
  style: { fontSize: 20, color: "white", letterSpacing: 1 },
  layout: { text: "a", lines: ["a"], width, height },
  metrics: { lineHeight: 20, width: (value) => value.length * 10 },
});

it("draws a text raster over 2048 px from a smaller bitmap instead of throwing, and says so once", () => {
  const spec = textRasterSpec(request(3000, 40));
  expect(spec.width).toBeLessThanOrEqual(2048 + 1);
  expect(spec.height).toBeLessThan(40);
  expect(spec.scale).toBeLessThan(1);
  textRasterSpec(request(3000, 40));
  expect(warnings.count("C04_RASTER_SIZE")).toBe(1);
  // The display size is the logical size: the bitmap is scaled back up.
  expect(spec.width / spec.scale).toBeGreaterThanOrEqual(3000);
});

it("keeps normal sizes sharp and silent", () => {
  const spec = textRasterSpec(request(300, 40));
  expect(spec.scale).toBeGreaterThanOrEqual(1);
  expect(warnings.count("C04_RASTER_SIZE")).toBe(0);
});
