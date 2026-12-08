import { sceneWorld, type Affine } from "../../layout/affine";
import type { LayoutRect } from "../../layout/flexLayout";
import type { SceneValue } from "../../scene/sceneGraph.types";
import type { UiResolution } from "../../scene/uiResolution";

export function displayDensity(world: Affine, resolution: UiResolution) {
  const [x, y] = resolution.pixelScale;
  return Math.max(Math.hypot(world[0] * x, world[1] * y), Math.hypot(world[2] * x, world[3] * y));
}

/** Snap absolute edges before converting back to local coordinates. Siblings
 * which share an edge then still share it, even below fractional transforms. */
export function snapDisplayFrame(
  logical: Affine,
  actual: Affine,
  parent: Affine,
  rect: LayoutRect,
  resolution: UiResolution,
  fields: Record<string, SceneValue>,
): LayoutRect {
  if (
    logical[1] !== 0 ||
    logical[2] !== 0 ||
    logical[0] <= 0 ||
    logical[3] <= 0 ||
    parent[0] <= 0 ||
    parent[3] <= 0 ||
    parent[1] !== 0 ||
    parent[2] !== 0 ||
    !Array.isArray(fields.translation)
  )
    return rect;
  const [sx, sy] = resolution.pixelScale;
  const [ox, oy] = resolution.offset;
  const px = logical[4] * sx + ox;
  const py = logical[5] * sy + oy;
  const dx = logical[0] * sx;
  const dy = logical[3] * sy;
  const x = Math.round(px);
  const y = Math.round(py);
  const translation = fields.translation as number[];
  fields.translation = [
    translation[0] + (x - (actual[4] * sx + ox)) / (parent[0] * sx),
    translation[1] + (y - (actual[5] * sy + oy)) / (parent[3] * sy),
  ];
  const width = (Math.round(px + rect.width * dx) - x) / dx;
  const height = (Math.round(py + rect.height * dy) - y) / dy;
  if (typeof fields.width === "number")
    fields.width = (Math.round(px + fields.width * dx) - x) / dx;
  if (typeof fields.height === "number")
    fields.height = (Math.round(py + fields.height * dy) - y) / dy;
  if (Array.isArray(fields.clippingRect)) {
    const [left, top, w, h] = fields.clippingRect as number[];
    const cx = Math.round(px + left * dx);
    const cy = Math.round(py + top * dy);
    const width = (Math.round(px + (left + w) * dx) - cx) / dx;
    const height = (Math.round(py + (top + h) * dy) - cy) / dy;
    fields.clippingRect = [(cx - x) / dx, (cy - y) / dy, width, height];
    // SceneGraph treats an empty clippingRect as no clip.
    if (width <= 0 || height <= 0) fields.visible = false;
  }
  return { ...rect, width, height };
}

/** Snap the ink origin of a label, including a quarter-turned glyph. Keep
 * its layout box and authored pivot, and leave other rotations alone. */
export function snapDisplayTextOrigin(
  parent: Affine,
  resolution: UiResolution,
  fields: Record<string, SceneValue>,
) {
  const [a, b, c, d, x, y] = sceneWorld(parent, fields);
  const nearZero = (value: number) => Math.abs(value) < 1e-6;
  if (!(nearZero(b) && nearZero(c)) && !(nearZero(a) && nearZero(d))) return;
  const [pa, pb, pc, pd] = parent;
  const determinant = pa * pd - pb * pc;
  if (nearZero(determinant)) return;
  const [sx, sy] = resolution.pixelScale;
  const [ox, oy] = resolution.offset;
  const px = x * sx + ox;
  const py = y * sy + oy;
  const dx = (Math.round(px) - px) / sx;
  const dy = (Math.round(py) - py) / sy;
  if (nearZero(dx) && nearZero(dy)) return;
  const [left, top] = (fields.translation as number[] | undefined) ?? [0, 0];
  fields.translation = [
    left + (pd * dx - pc * dy) / determinant,
    top + (pa * dy - pb * dx) / determinant,
  ];
}
