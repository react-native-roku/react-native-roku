import { vi } from "vitest";
import { DirectLayout } from "./layout";

const calculate = DirectLayout.prototype.calculate;
/** A commit can call calculate without asking Yoga to solve anything. */
export function observeLayout() {
  const style = vi.spyOn(DirectLayout.prototype, "updateStyle");
  let solves = 0,
    measures = 0;
  const spy = vi.spyOn(DirectLayout.prototype, "calculate").mockImplementation(function (
    this: DirectLayout,
    ...args
  ) {
    const before = this.calculations,
      measured = this.measures;
    const moved = calculate.apply(this, args);
    solves += this.calculations - before;
    measures += this.measures - measured;
    return moved;
  });
  return {
    get solves() {
      return solves;
    },
    get measures() {
      return measures;
    },
    get styles() {
      return style.mock.calls.length;
    },
    clear() {
      solves = measures = 0;
      style.mockClear();
    },
    restore() {
      spy.mockRestore();
      style.mockRestore();
    },
  };
}
