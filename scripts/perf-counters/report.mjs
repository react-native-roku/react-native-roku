import assert from "node:assert/strict";
import { standaloneTolerances, tolerances } from "./counters.mjs";

export const schema = "rnr-host-counters/v1";
export const standaloneSchema = "rnr-host-counters/v2";

function limitsFor(report) {
  assert.ok([schema, standaloneSchema].includes(report.schema), "Counter report schema mismatch");
  return report.schema === standaloneSchema ? standaloneTolerances : tolerances;
}

export function verifyReport(report) {
  const limits = limitsFor(report);
  const workloads = Object.entries(report.workloads);
  assert.ok(workloads.length, "Counter report is empty");
  for (const [workload, steps] of workloads) {
    assert.ok(steps.startup?.commits > 0, `${workload} did not commit at startup`);
    for (const [step, counters] of Object.entries(steps)) {
      assert.deepEqual(
        Object.keys(counters).sort(),
        Object.keys(limits).sort(),
        `${workload}/${step} counter names`,
      );
      for (const [counter, value] of Object.entries(counters))
        assert.ok(
          Number.isSafeInteger(value) && value >= 0,
          `${workload}/${step} invalid ${counter}`,
        );
    }
  }
}

export function compareReports(before, after) {
  verifyReport(before);
  verifyReport(after);
  assert.equal(after.schema, before.schema, "Compare reports with the same schema");
  const limits = limitsFor(before);
  const keys = (object) => Object.keys(object).sort();
  assert.deepEqual(keys(after.workloads), keys(before.workloads), "Counter workloads changed");
  const changes = [];
  for (const workload of keys(before.workloads)) {
    const baseSteps = before.workloads[workload];
    const currentSteps = after.workloads[workload];
    assert.deepEqual(keys(currentSteps), keys(baseSteps), `${workload} steps changed`);
    for (const step of Object.keys(baseSteps)) {
      for (const [counter, tolerance] of Object.entries(limits)) {
        const from = baseSteps[step][counter];
        const to = currentSteps[step][counter];
        if (from !== to)
          changes.push({
            workload,
            step,
            counter,
            from,
            to,
            regression: to - from > Math.floor(from * tolerance),
          });
      }
    }
  }
  return changes;
}

export function printComparison(before, after) {
  const changes = compareReports(before, after);
  const failures = changes.filter((change) => change.regression);
  for (const { workload, step, counter, from, to, regression } of changes)
    console.log(
      `${regression ? "FAIL" : "    "} ${workload}/${step} ${counter}: ${from} -> ${to} (${to > from ? "+" : ""}${to - from})`,
    );
  console.log(
    failures.length ? `${failures.length} counter regressions` : "Host counter gate passed",
  );
  return failures.length === 0;
}
