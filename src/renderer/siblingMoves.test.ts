import fc from "fast-check";
import { expect, it } from "vitest";
import { siblingMoves } from "./siblingMoves";

// For small groups we can try every subset of old children that could stay.
function mostKept(order: number[], at = 0, last = -1): number {
  if (at === order.length) return 0;
  const skip = mostKept(order, at + 1, last);
  if (order[at] <= last) return skip;
  return Math.max(skip, 1 + mostKept(order, at + 1, order[at]));
}

it("reaches the requested order with the fewest inserts across mixed edits", () => {
  const existing = [0, 1, 2, 3, 4, 5, 6];
  const children = fc.shuffledSubarray([...existing, 7, 8, 9]);
  fc.assert(
    fc.property(children, (wanted) => {
      const previous = wanted.map((id) => (id < existing.length ? id : -1));
      const moves = siblingMoves(previous);
      expect(moves.length).toBe(wanted.length - mostKept(previous));
      const current = existing.filter((id) => wanted.includes(id));
      for (const at of moves) {
        const old = current.indexOf(wanted[at]);
        if (old >= 0) current.splice(old, 1);
        const before = at + 1 === wanted.length ? current.length : current.indexOf(wanted[at + 1]);
        expect(before).toBeGreaterThanOrEqual(0);
        current.splice(before, 0, wanted[at]);
      }
      expect(current).toEqual(wanted);
    }),
    { seed: 8261, numRuns: 300 },
  );
});
