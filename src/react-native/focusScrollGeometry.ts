import type { TVFocusScrollTarget } from "./nativeHostContext";

export interface FocusScrollProps {
  readonly contentInset?: {
    readonly top?: number;
    readonly left?: number;
    readonly bottom?: number;
    readonly right?: number;
  };
  readonly snapToInterval?: number;
  readonly snapToAlignment?: "start" | "center" | "end";
  readonly snapToOffsets?: readonly number[];
}

/** Every offset in this closed range reveals the target. Snapping narrows it
 * to one offset. Keeping a range lets the remote use the current physical
 * translation, even if several keys arrive before React receives the first. */
export type ScrollBounds = readonly [minimum: number, maximum: number];

export const clampScroll = (offset: number, [minimum, maximum]: ScrollBounds): number =>
  Math.min(maximum, Math.max(minimum, offset));

const inset = (value?: number): number =>
  value && Number.isFinite(value) ? Math.max(0, value) : 0;

// A long shelf reuses its stops for each focusable card in several tables.
const sortedOffsets = new WeakMap<readonly number[], number[]>();
function nearestStop(offsets: readonly number[], ideal: number): number | undefined {
  let sorted = sortedOffsets.get(offsets);
  if (!sorted) {
    sorted = offsets.filter(Number.isFinite).sort((a, b) => a - b);
    sortedOffsets.set(offsets, sorted);
  }
  let low = 0,
    high = sorted.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (sorted[middle] < ideal) low = middle + 1;
    else high = middle;
  }
  const before = sorted[low - 1],
    after = sorted[low];
  return before === undefined || (after !== undefined && after - ideal < ideal - before)
    ? after
    : before;
}

export function focusScrollBounds(
  target: TVFocusScrollTarget,
  props: FocusScrollProps,
): ScrollBounds {
  const { horizontal, start, size, viewport, content } = target;
  const before = inset(horizontal ? props.contentInset?.left : props.contentInset?.top);
  const after = inset(horizontal ? props.contentInset?.right : props.contentInset?.bottom);
  const visible = Math.max(0, viewport - before - after);
  const travel: ScrollBounds = [0, Math.max(0, content - viewport)];
  const last = clampScroll(start - before, travel);
  const first = Math.min(last, clampScroll(start + size + after - viewport, travel));
  const bounds: ScrollBounds = [first, last];
  if (first === last) return bounds;
  const align = props.snapToAlignment === "center" ? 0.5 : props.snapToAlignment === "end" ? 1 : 0;
  const ideal = start - before - (visible - size) * align;
  const offsets = props.snapToOffsets;
  if (Array.isArray(offsets) && offsets.length) {
    const nearest = nearestStop(offsets, ideal);
    if (nearest !== undefined) {
      const position = clampScroll(nearest, bounds);
      return [position, position];
    }
  }
  const interval = props.snapToInterval;
  if (interval && Number.isFinite(interval) && interval > 0) {
    // The regular stops are interval-sized cells on the content's origin.
    const origin = -before - (visible - interval) * align;
    const position = clampScroll(
      origin + Math.round((ideal - origin) / interval) * interval,
      bounds,
    );
    return [position, position];
  }
  return bounds;
}
