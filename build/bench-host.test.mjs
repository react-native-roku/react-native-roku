import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

test("the title workload is deterministic and every measured operation has a reference count", () => {
  const run = () =>
    JSON.parse(
      execFileSync(process.execPath, ["scripts/bench-host.mjs", "--compare=HEAD"], {
        encoding: "utf8",
      }),
    );
  const first = run();
  const second = run();
  assert.deepEqual(first.phases, second.phases);
  assert.deepEqual(first.comparison, second.comparison);
  assert.ok(first.phases.coldOpen.fontCreates > 0);
  assert.equal(first.phases.coldOpen.fontLoads, 0);
  assert.ok(first.phases.coldOpen.drawRequests > 0);
  assert.ok(first.phases.coldOpen.rasterBytes > first.phases.warmOpen.rasterBytes);
  for (const [phase, counts] of Object.entries(first.phases)) {
    for (const [name, value] of Object.entries(counts)) {
      assert.ok(Number.isInteger(value) && value >= 0, `${phase}.${name}`);
      assert.equal(
        first.comparison.delta[phase][name],
        value - first.comparison.phases[phase][name],
      );
    }
  }
});
