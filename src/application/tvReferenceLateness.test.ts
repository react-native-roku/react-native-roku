import { expect, it } from "vitest";
import { observeLateness } from "../../examples/tv-reference/src/referenceLateness";

it("measures individual 50 ms wake deadlines without counting prior lateness twice", () => {
  let time = 1000;
  const probe = observeLateness(() => time);
  for (const next of [1050, 1175, 1225, 1275]) {
    time = next;
    probe.tick();
  }
  expect(probe.startedAt).toBe(1000);
  expect(probe.samples).toEqual([
    [1050, 1050],
    [1100, 1175],
    [1225, 1225],
    [1275, 1275],
  ]);
});
