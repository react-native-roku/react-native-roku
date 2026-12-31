/**
 * Given old sibling indices in desired order (-1 for a new child), return
 * the positions to insert, right to left so each next sibling is an anchor.
 * Children we leave alone must form an increasing subsequence. Keeping a
 * longest one minimizes moves, even when a whole block crosses another.
 */
export function siblingMoves(previous: readonly number[]): number[] {
  // tails[k] ends the increasing subsequence of length k+1 with the smallest
  // old index so far. Links preserve that subsequence when a tail changes.
  const tails: number[] = [];
  const links: number[] = [];
  for (let i = 0; i < previous.length; i++) {
    const index = previous[i];
    if (index < 0) continue;
    let low = 0;
    let high = tails.length;
    if (high && previous[tails[high - 1]] < index) low = high;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (previous[tails[mid]] < index) low = mid + 1;
      else high = mid;
    }
    links[i] = low ? tails[low - 1] : -1;
    tails[low] = i;
  }

  const moves: number[] = [];
  let keep = tails.length ? tails[tails.length - 1] : -1;
  for (let i = previous.length - 1; i >= 0; i--) {
    if (i === keep) keep = links[i];
    else moves.push(i);
  }
  return moves;
}
