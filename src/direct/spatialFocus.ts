import type { GeometryElement } from "./engine.types";
import type { LayoutRect } from "../layout/flexLayout";
import type { NativePlacement } from "../react-native/nativeHostContext";
import type { RowShift } from "../react-native/root/focusTable";
import type { FocusDirection } from "../react-native/root/nativeOverrides";

interface Bounds {
  id: string;
  row?: number;
  x: number;
  y: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
}
type Candidates = readonly (readonly [string, Pick<NativePlacement, "global" | "node">])[];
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

interface Match {
  id?: string;
  beam: boolean;
  score: number;
}

interface Projection {
  bounds: Bounds[];
  backward: Match;
  forward: Match;
  next?: FocusDirection;
  row?: number;
  dx?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

/** The table asks for up, down, left and right in order. Score the two
 * halves of an axis together. A live key only needs its own direction. */
export function preparedSpatialFocus() {
  // Keep only IDs and coordinates, never a placement or a handle.
  const projections = new WeakMap<Candidates, Projection>();
  return (
    candidates: Candidates,
    origin: LayoutRect,
    direction: FocusDirection,
    table = false,
    shift?: RowShift,
  ) => {
    if (!measurable(origin)) return;
    let projection = projections.get(candidates);
    if (!projection) {
      const bounds: Bounds[] = [];
      for (const [id, { global: r, node }] of candidates) {
        if (!measurable(r)) continue;
        const element: GeometryElement | undefined = node;
        let layer = element?.publishedPlacement?.parent;
        while (layer && !layer.props.layout?.focusScroll?.horizontal)
          layer = layer.publishedPlacement?.parent;
        bounds.push({
          id,
          row: layer?.handle.nativeRef?.id,
          x: r.x,
          y: r.y,
          right: r.x + r.width,
          bottom: r.y + r.height,
          centerX: r.x + r.width / 2,
          centerY: r.y + r.height / 2,
        });
      }
      projection = {
        bounds,
        backward: { beam: false, score: Infinity },
        forward: { beam: false, score: Infinity },
      };
      projections.set(candidates, projection);
    }
    const { bounds, backward, forward } = projection;
    // An explicit target can skip either half of a pair. Match the axis and
    // the exact source box before using the other answer, including a miss.
    if (
      table &&
      projection.next === direction &&
      projection.row === shift?.id &&
      projection.dx === shift?.dx &&
      projection.x === origin.x &&
      projection.y === origin.y &&
      projection.width === origin.width &&
      projection.height === origin.height
    )
      return forward.id;

    const horizontal = direction === "left" || direction === "right";
    const wantsForward = direction === "right" || direction === "down";
    const scanForward = table || wantsForward;
    const scanBackward = !wantsForward;
    projection.next = undefined;
    backward.id = forward.id = undefined;
    backward.beam = forward.beam = false;

    const start = horizontal ? origin.x : origin.y,
      size = horizontal ? origin.width : origin.height;
    const end = start + size;
    const committedCross = horizontal ? origin.y : origin.x,
      crossSize = horizontal ? origin.height : origin.width;
    const projectedCross = committedCross + (shift?.dx ?? 0);
    const halfCross = crossSize / 2;
    for (let index = 0; index < bounds.length; index++) {
      const candidate = bounds[index];
      const low = horizontal ? candidate.x : candidate.y,
        high = horizontal ? candidate.right : candidate.bottom;
      // Use the shared search's full inequalities even when adding a tiny
      // positive width rounds back to the same coordinate.
      let match: Match;
      if (scanForward && (start < low || end <= low) && end < high) match = forward;
      else if (scanBackward && (end > high || start >= high) && start > low) match = backward;
      else continue;
      // Cards in the same row move together. Cards outside that row
      // see the new horizontal position of the focused control.
      const cross = shift && candidate.row === shift.id ? committedCross : projectedCross;
      const crossEnd = cross + crossSize;
      const beam = horizontal
        ? candidate.y < crossEnd && candidate.bottom > cross
        : candidate.x < crossEnd && candidate.right > cross;
      if (match.beam && !beam) continue;
      const gap = match === forward ? low - end : start - high;
      const major = gap > 0 ? gap : 0;
      // Keep the live search's subtraction order for near ties.
      const minor = (horizontal ? candidate.centerY : candidate.centerX) - cross - halfCross;
      const score = 13 * major * major + minor * minor;
      if (match.id === undefined || (beam && !match.beam) || score < match.score) {
        match.id = candidate.id;
        match.beam = beam;
        match.score = score;
      }
    }
    if (table && scanBackward) {
      projection.next = horizontal ? "right" : "down";
      projection.row = shift?.id;
      projection.dx = shift?.dx;
      projection.x = origin.x;
      projection.y = origin.y;
      projection.width = origin.width;
      projection.height = origin.height;
    }
    return wantsForward ? forward.id : backward.id;
  };
}
