import { degraded } from "../host/degrade";
import type { SceneFields } from "../scene/sceneGraph.types";
export interface GradientSpec {
  readonly start: { x: number; y: number };
  readonly end: { x: number; y: number };
  readonly locations: readonly number[];
}
/** Project authored endpoints onto the Effect's full-box gradient axis. */
export function gradientFields(
  requested: GradientSpec,
  width: number,
  height: number,
): SceneFields {
  // Endpoints and stops outside [0,1] are clamped and stops that go backwards
  // are raised to the one before, as CSS gradients treat them.
  const clamp = (value: number, fallback: number) =>
    Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
  const clean = {
    start: { x: clamp(requested.start.x, 0.5), y: clamp(requested.start.y, 0) },
    end: { x: clamp(requested.end.x, 0.5), y: clamp(requested.end.y, 1) },
    locations: requested.locations.map((value, index) => clamp(value, index ? 1 : 0)),
  };
  for (let index = 1; index < clean.locations.length; index++)
    clean.locations[index] = Math.max(clean.locations[index], clean.locations[index - 1]);
  const spec: GradientSpec = clean;
  if (
    [
      requested.start.x,
      requested.start.y,
      requested.end.x,
      requested.end.y,
      ...requested.locations,
    ].some((value) => !Number.isFinite(value) || value < 0 || value > 1) ||
    requested.locations.some((value, index) => index > 0 && value < requested.locations[index - 1])
  )
    degraded(
      "C03_GRADIENT",
      "Gradient endpoints and stops must be within [0,1] and in order; they are clamped and ordered.",
      "C03_GRADIENT:range",
    );
  if (!width || !height) return { gradientAngle: 0, gradientStops: spec.locations };
  const gx = (spec.end.x - spec.start.x) * width,
    gy = (spec.end.y - spec.start.y) * height,
    length = Math.hypot(gx, gy);
  if (!length) {
    degraded(
      "C03_GRADIENT",
      "A gradient needs different start and end points; this one is drawn top to bottom.",
      "C03_GRADIENT:endpoints",
    );
    return { gradientAngle: 0, gradientStops: spec.locations };
  }
  const dx = gx / length,
    dy = gy / length,
    minimum = Math.min(0, width * dx) + Math.min(0, height * dy),
    span = Math.abs(width * dx) + Math.abs(height * dy);
  const start = spec.start.x * width * dx + spec.start.y * height * dy;
  return {
    // SceneGraph measures clockwise from up in screen coordinates.
    gradientAngle: ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360,
    gradientStops: spec.locations.map((stop) =>
      Math.max(0, Math.min(1, (start + stop * length - minimum) / span)),
    ),
  };
}
