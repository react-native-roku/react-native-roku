/** The predicate must change from false to true at most once when ordered.
 * Unordered frames keep the original first-match behavior. */
export function firstFrameMatch<T>(
  frames: readonly T[],
  ordered: boolean,
  matches: (frame: T) => boolean,
): number {
  if (!ordered) return frames.findIndex(matches);
  let low = 0,
    high = frames.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (matches(frames[middle])) high = middle;
    else low = middle + 1;
  }
  return low === frames.length ? -1 : low;
}
