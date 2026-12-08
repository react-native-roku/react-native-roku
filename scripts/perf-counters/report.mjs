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
export const journeySchema = "rnr-host-reference-journeys/v2";
const journeyCapsSchema = "rnr-host-reference-journey-caps/v2";
export const directGateCounters = new Set([
  "jsFunctionCalls",
  "nodeVisits",
  "nativeFieldWrites",
  "nativeNodeCreates",
  "yogaCalculations",
  "firstJsFunctionCalls",
]);
const journeyCounters = [...directGateCounters];

function limitsFor(report) {
  switch (report.schema) {
    case schema:
      return tolerances;
    case standaloneSchema:
      return standaloneTolerances;
    case engineSchema:
      assert.ok(["planned", "direct"].includes(report.engine), "Counter report engine missing");
      return engineTolerances;
    case "rnr-host-reference-journeys/v1":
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
  if (report.schema === journeySchema)
    assert.deepEqual(
      Object.keys(report.phaseEndsMs ?? {}).sort(),
      Object.keys(report.workloads).sort(),
      "Journey clock must name every workload",
    );
  for (const [workload, steps] of workloads) {
    assert.ok(steps.startup?.commits > 0, `${workload} did not commit at startup`);
    if (report.schema === journeySchema) {
      const ends = report.phaseEndsMs[workload];
      assert.deepEqual(
        Object.keys(ends),
        Object.keys(steps),
        `${workload} phase deadlines must match phase order`,
      );
      let previous = 0;
      for (const end of Object.values(ends)) {
        assert.ok(
          Number.isSafeInteger(end) && end > previous,
          `${workload} invalid phase deadline`,
        );
        previous = end;
      }
    }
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
  if (before.schema === journeySchema)
    assert.deepEqual(after.phaseEndsMs, before.phaseEndsMs, "Journey phase deadlines changed");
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

export function journeyTotals(report) {
  return Object.fromEntries(
    Object.entries(report.workloads).map(([name, steps]) => [
      name,
      Object.fromEntries(
        journeyCounters.map((counter) => [
          counter,
          Object.values(steps).reduce((total, step) => total + step[counter], 0),
        ]),
      ),
    ]),
  );
}

export function journeyCapsFromReport(report) {
  const phases = Object.fromEntries(
    Object.entries(report.workloads).map(([name, steps]) => [
      name,
      Object.fromEntries(
        Object.entries(steps).map(([label, step]) => [
          label,
          Object.fromEntries(journeyCounters.map((counter) => [counter, step[counter]])),
        ]),
      ),
    ]),
  );
  return {
    schema: journeyCapsSchema,
    replyDelayMs: report.replyDelayMs,
    phaseEndsMs: report.phaseEndsMs,
    phases,
    totals: journeyTotals(report),
  };
}

export function compareJourneyCaps(caps, report) {
  verifyReport(report);
  assert.equal(report.schema, journeySchema, "Expected a fixed-clock journey report");
  assert.equal(report.engine, "direct", "Expected a direct journey report");
  assert.equal(caps.schema, journeyCapsSchema, "Expected direct journey caps");
  assert.equal(caps.replyDelayMs, report.replyDelayMs, "Counter reply schedules changed");
  assert.deepEqual(caps.phaseEndsMs, report.phaseEndsMs, "Journey phase deadlines changed");
  const keys = (values) => Object.keys(values ?? {}).sort();
  assert.deepEqual(keys(caps.phases), keys(report.workloads), "Missing journey phase caps");
  assert.deepEqual(keys(caps.totals), keys(report.workloads), "Missing journey total caps");
  const changes = [];
  const totals = journeyTotals(report);
  const check = (workload, step, limits, actual) => {
    assert.deepEqual(keys(limits), [...journeyCounters].sort(), `${workload}/${step} caps`);
    for (const counter of journeyCounters) {
      const from = limits[counter];
      assert.ok(
        Number.isSafeInteger(from) && from >= 0,
        `${workload}/${step} invalid ${counter} cap`,
      );
      const to = actual[counter];
      if (from !== to) changes.push({ workload, step, counter, from, to, regression: to > from });
    }
  };
  for (const [workload, steps] of Object.entries(report.workloads)) {
    const limits = caps.phases[workload];
    assert.deepEqual(keys(limits), keys(steps), `${workload} phase caps changed`);
    for (const [step, actual] of Object.entries(steps)) check(workload, step, limits[step], actual);
    check(workload, "total", caps.totals[workload], totals[workload]);
  }
  return changes;
}

function printChanges(changes) {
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

export function printComparison(before, after, counters) {
  return printChanges(
    compareReports(before, after).filter(({ counter }) => !counters || counters.has(counter)),
  );
}

export function printJourneyComparison(caps, report) {
  return printChanges(compareJourneyCaps(caps, report));
}
