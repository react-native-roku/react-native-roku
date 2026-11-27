import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  compareHostTimings,
  formatComparison,
  summarizeHostTimings,
} from "../scripts/host-performance-trend.mjs";
import { packageRoot } from "./index.mjs";

const script = fileURLToPath(new URL("../scripts/host-performance.mjs", import.meta.url));
const trend = fileURLToPath(new URL("../scripts/host-performance-trend.mjs", import.meta.url));
test("host benchmark requires an explicit archive", () => {
  const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Choose an explicit --archive/);
  assert.ok(!result.stdout.includes("launching"));
});
test("host benchmark rejects a directory in place of an archive", () => {
  const root = mkdtempSync(resolve(tmpdir(), "host-performance-input-"));
  try {
    writeFileSync(resolve(root, "package.json"), JSON.stringify({ name: "foreign-workspace" }));
    const result = spawnSync(process.execPath, [script, "--archive=" + root], {
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--archive=FILE/);
    assert.ok(!result.stdout.includes("launching"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("host benchmark checks the comparison inputs before preparing anything", () => {
  const root = mkdtempSync(resolve(tmpdir(), "host-performance-compare-"));
  try {
    const archive = resolve(root, "runtime.tgz");
    writeFileSync(archive, "not really an archive");
    for (const [flag, message] of [
      ["--base-archive=" + resolve(root, "missing.tgz"), /--base-archive must name/],
      ["--baseline=" + resolve(root, "missing.json"), /--baseline must name/],
      ["--threshold=0.5", /--threshold >= 1/],
    ]) {
      const result = spawnSync(
        process.execPath,
        [script, "--archive=" + archive, "--output=" + resolve(root, "out"), flag],
        { encoding: "utf8" },
      );
      assert.notEqual(result.status, 0, flag);
      assert.match(result.stderr, message);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/** A host workload report with fixed samples per workload and size. */
function report(samples) {
  return {
    schema: "rnr-host-performance/v1",
    diagnostic: false,
    node: "v24.0.0",
    results: Object.entries(samples).flatMap(([metric, times]) => {
      const [workload, size] = metric.split("/");
      const dimension = size.endsWith("-rows")
        ? { size: "virtual-list", dataLength: Number.parseInt(size) }
        : { size };
      // Split the samples across two rounds, as the real workload does.
      const half = Math.ceil(times.length / 2);
      return [times.slice(0, half), times.slice(half)].map((part, index) => ({
        ...dimension,
        workload,
        round: index + 1,
        columns: ["ms", "batch"],
        raw: part.map((ms) => [ms, 1]),
      }));
    }),
  };
}

test("host timings pool both rounds into one median per workload and size", () => {
  const summary = summarizeHostTimings(
    report({ "focus-style/large": [1, 2, 3, 100], "virtual-list-scroll/1000-rows": [4, 5, 6] }),
  );
  assert.deepEqual(summary.metrics, {
    "focus-style/large": 2.5,
    "virtual-list-scroll/1000-rows": 5,
  });
  assert.equal(summary.samplesPerMetric, 3);
  assert.equal(summarizeHostTimings(summary), summary);
  assert.throws(() => summarizeHostTimings({ ...report({}), diagnostic: true }), /Diagnostic/);
  assert.throws(() => summarizeHostTimings({ results: [] }), /Expected a host workload/);
});

test("host timing comparison flags only large, meaningful slowdowns", () => {
  const reference = summarizeHostTimings(
    report({
      "focus-style/large": [2],
      "same-element-control/small": [0.01],
      "unmount/small": [1],
    }),
  );
  const current = summarizeHostTimings(
    report({ "focus-style/large": [3.2], "same-element-control/small": [0.05], "mount/new": [1] }),
  );
  const comparison = compareHostTimings(current, reference, { threshold: 1.5, minDeltaMs: 0.1 });
  assert.equal(comparison.passed, false);
  assert.deepEqual(comparison.slower, ["focus-style/large"]);
  const status = Object.fromEntries(comparison.rows.map((row) => [row.metric, row.status]));
  // 5x slower but only 0.04 ms: noise, not a regression.
  assert.equal(status["same-element-control/small"], "ok");
  assert.equal(status["unmount/small"], "missing");
  assert.equal(status["mount/new"], "new");
  assert.equal(compareHostTimings(current, reference, { threshold: 2 }).passed, true);
  assert.match(formatComparison(comparison, "Example"), /focus-style\/large.*1\.6 {2}<- slower/);
});

test("the committed host baseline is a valid timings summary", () => {
  const baseline = JSON.parse(readFileSync(resolve(packageRoot, "benchmarks/host-baseline.json")));
  assert.equal(baseline.schema, "rnr-host-timings/v1");
  assert.ok(Object.keys(baseline.metrics).length >= 20);
  assert.ok(Object.values(baseline.metrics).every((ms) => Number.isFinite(ms) && ms >= 0));
  assert.ok(baseline.machine?.cpu, "The baseline records the machine it came from");
  assert.equal(compareHostTimings(baseline, baseline).passed, true);
});

test("the trend command exits nonzero for a slower run", () => {
  const root = mkdtempSync(resolve(tmpdir(), "host-performance-trend-"));
  try {
    writeFileSync(
      resolve(root, "before.json"),
      JSON.stringify(report({ "focus-style/large": [1] })),
    );
    writeFileSync(
      resolve(root, "after.json"),
      JSON.stringify(report({ "focus-style/large": [9] })),
    );
    const run = (...files) =>
      spawnSync(process.execPath, [trend, ...files.map((file) => resolve(root, file))], {
        encoding: "utf8",
      });
    assert.equal(run("after.json", "before.json").status, 1);
    assert.equal(run("before.json", "after.json").status, 0);
    assert.equal(run("before.json").status, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
