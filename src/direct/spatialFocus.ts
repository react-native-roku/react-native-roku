import type { LayoutRect } from "../layout/flexLayout";
import type { NativePlacement } from "../react-native/nativeHostContext";
import type { FocusDirection } from "../react-native/root/nativeOverrides";

interface Bounds {
  id: string;
  x: number;
  y: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
type Candidates = readonly (readonly [string, Pick<NativePlacement, "global">])[];
function measurable(r: LayoutRect) {
  return (
    Number.isFinite(r.x) &&
    Number.isFinite(r.y) &&
    Number.isFinite(r.width) &&
    Number.isFinite(r.height) &&
    r.width > 0 &&
    r.height > 0
  );
}

/** The native router requests four directions for many origins from the same
 * eligible pool. Project its bounds once. Guides and live key handling still
 * use the shared search, including its dynamic eligibility checks. */
export function preparedSpatialFocus() {
  // Each projection contains only IDs and bounds, with the pool as its weak key.
  const projections = new WeakMap<Candidates, Bounds[]>();
  return (candidates: Candidates, origin: LayoutRect, direction: FocusDirection) => {
    if (!measurable(origin)) return;
    let bounds = projections.get(candidates);
    if (!bounds) {
      bounds = [];
      for (const [id, { global: r }] of candidates) {
        if (measurable(r))
          bounds.push({
            id,
            x: r.x,
            y: r.y,
            right: r.x + r.width,
            bottom: r.y + r.height,
            width: r.width,
            height: r.height,
          });
      }
      projections.set(candidates, bounds);
    }
    const horizontal = direction === "left" || direction === "right";
    const forward = direction === "right" || direction === "down";
    const start = horizontal ? origin.x : origin.y,
      size = horizontal ? origin.width : origin.height;
    const end = start + size;
    const cross = horizontal ? origin.y : origin.x,
      crossSize = horizontal ? origin.height : origin.width;
    let result: string | undefined;
    let bestBeam = false,
      bestScore = Infinity;
    for (const candidate of bounds) {
      const low = horizontal ? candidate.x : candidate.y,
        high = horizontal ? candidate.right : candidate.bottom;
      // Use the shared search's full inequalities even when adding a tiny
      // positive width rounds back to the same coordinate.
      if (
        forward
          ? !((start < low || end <= low) && end < high)
          : !((end > high || start >= high) && start > low)
      )
        continue;
      const side = horizontal ? candidate.y : candidate.x,
        span = horizontal ? candidate.height : candidate.width;
      const beam = side < cross + crossSize && side + span > cross;
      if (bestBeam && !beam) continue;
      const major = Math.max(0, forward ? low - end : start - high);
      const minor = side + span / 2 - cross - crossSize / 2;
      const score = 13 * major * major + minor * minor;
      if (result === undefined || (beam && !bestBeam) || score < bestScore) {
        result = candidate.id;
        bestBeam = beam;
        bestScore = score;
      }
    }
    return result;
  };
}
