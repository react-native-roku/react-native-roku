import assert from "node:assert/strict";
import {
  engineTolerances,
  journeyTolerances,
  standaloneTolerances,
  tolerances,
} from "./counters.mjs";

export const schema = "rnr-host-counters/v1";
export const standaloneSchema = "rnr-host-counters/v2";
export const engineSchema = "rnr-host-counters/v3";
export const journeySchema = "rnr-host-reference-journeys/v1";

function limitsFor(report) {
  switch (report.schema) {
    case schema:
      return tolerances;
    case standaloneSchema:
      return standaloneTolerances;
    case engineSchema:
      assert.ok(["planned", "direct"].includes(report.engine), "Counter report engine missing");
      return engineTolerances;
    case journeySchema:
      assert.ok(["planned", "direct"].includes(report.engine), "Counter report engine missing");
      return journeyTolerances;
    default:
      throw Error("Counter report schema mismatch");
  }
}

export function verifyReport(report) {
  const limits = limitsFor(report);
  const workloads = Object.entries(report.workloads);
  assert.ok(workloads.length, "Counter report is empty");
  for (const [workload, steps] of workloads) {
    assert.ok(steps.startup?.commits > 0, `${workload} did not commit at startup`);
    for (const [step, counters] of Object.entries(steps)) {
      const expected = Object.keys(limits);
      if ("nodeVisits" in limits) expected.push("nodeVisitsPerCommit");
      assert.deepEqual(
        Object.keys(counters).sort(),
        expected.sort(),
        `${workload}/${step} counter names`,
      );
      for (const counter of Object.keys(limits))
        assert.ok(
          Number.isSafeInteger(counters[counter]) && counters[counter] >= 0,
          `${workload}/${step} invalid ${counter}`,
        );
      if ("nodeVisits" in limits) {
        const visits = counters.nodeVisitsPerCommit;
        assert.ok(
          Array.isArray(visits) &&
            visits.length === counters.commits &&
            visits.every((value) => Number.isSafeInteger(value) && value >= 0) &&
            visits.reduce((total, value) => total + value, 0) <= counters.nodeVisits,
          `${workload}/${step} invalid nodeVisitsPerCommit`,
        );
      }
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

export function printComparison(before, after, counters) {
  const changes = compareReports(before, after).filter(
    ({ counter }) => !counters || counters.has(counter),
  );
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
