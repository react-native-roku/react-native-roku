// Run the host benchmark workload (benchmarks/shelf) against a packed archive.
//
//   node scripts/host-performance.mjs --archive=FILE.tgz --output=NEW_DIRECTORY
//     [--timing-only]              skip the instrumented structure pass
//     [--baseline=FILE.json]       fail if a median is slower than this saved summary allows
//     [--base-archive=BASE.tgz]    also run BASE.tgz in this job and compare against it
//     [--threshold=1.5]            allowed slowdown ratio for either comparison
//     [--min-delta-ms=0.1]         ignore slowdowns smaller than this many milliseconds
//     [--repeat=1]                 run the workload N times per archive (alternating
//                                  with the base) and keep each metric's fastest median
//     [--write-baseline=FILE.json] save this run's medians as a new baseline
//
// Results land in NEW_DIRECTORY/results[-N] (and base-results[-N]); comparisons
// in NEW_DIRECTORY/trend.json. The committed benchmarks/host-baseline.json is
// specific to the machine that measured it, so CI should prefer --base-archive.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  compareHostTimings,
  defaultMinDeltaMs,
  defaultThreshold,
  describeMachine,
  fastestHostTimings,
  formatComparison,
  summarizeHostTimings,
} from "./host-performance-trend.mjs";
import { prepareQualificationRun } from "./qualificationRun.mjs";

const args = process.argv.slice(2);
const option = (key) =>
  args
    .find((arg) => arg.startsWith("--" + key + "="))
    ?.split("=")
    .slice(1)
    .join("=");
const isFile = (path) => existsSync(path) && statSync(path).isFile();
const archive = option("archive");
assert.ok(archive && isFile(archive), "Choose an explicit --archive=FILE.tgz");
const baseArchive = option("base-archive");
assert.ok(!baseArchive || isFile(baseArchive), "--base-archive must name a .tgz file");
const baseline = option("baseline");
assert.ok(!baseline || isFile(baseline), "--baseline must name a saved timings file");
const threshold = Number(option("threshold") ?? defaultThreshold);
const minDeltaMs = Number(option("min-delta-ms") ?? defaultMinDeltaMs);
assert.ok(threshold >= 1 && minDeltaMs >= 0, "Choose --threshold >= 1 and --min-delta-ms >= 0");
const repeat = Number(option("repeat") ?? 1);
assert.ok(Number.isInteger(repeat) && repeat >= 1 && repeat <= 10, "Choose --repeat from 1 to 10");
assert.ok(option("output"), "Choose an explicit --output=NEW_DIRECTORY");
const output = resolve(option("output"));
assert.ok(
  ["consumer", "results", "base-consumer", "base-results", "trend.json"].every(
    (name) => !existsSync(resolve(output, name)),
  ),
  "Choose a fresh output directory",
);
const shelf = resolve(import.meta.dirname, "../benchmarks/shelf");
prepareQualificationRun({
  projectRoot: resolve(import.meta.dirname, ".."),
  label: "host-performance",
});
mkdirSync(output, { recursive: true, mode: 0o700 });

function prepare(file, prefix) {
  const workspace = resolve(output, prefix + "consumer");
  execFileSync(
    process.execPath,
    [resolve(shelf, "prepare.mjs"), resolve(file), workspace, "host"],
    { stdio: "inherit" },
  );
  return { workspace, prefix, runs: [] };
}
function measure(target, index) {
  const results = resolve(output, target.prefix + "results" + (index ? "-" + (index + 1) : ""));
  execFileSync(
    process.execPath,
    [
      resolve(shelf, "host.mjs"),
      target.workspace,
      results,
      "catalog",
      ...(args.includes("--timing-only") ? ["--timing-only"] : []),
    ],
    { stdio: "inherit" },
  );
  target.runs.push(
    summarizeHostTimings(JSON.parse(readFileSync(resolve(results, "timing.json"), "utf8"))),
  );
}

const baseTarget = baseArchive ? prepare(baseArchive, "base-") : null;
const candidateTarget = prepare(archive, "");
// Alternate base and candidate so a busy moment on the machine hits both, and
// keep each metric's fastest median, which is the least disturbed reading.
for (let index = 0; index < repeat; index++) {
  if (baseTarget) measure(baseTarget, index);
  measure(candidateTarget, index);
}
const base = baseTarget ? fastestHostTimings(baseTarget.runs) : null;
const candidate = fastestHostTimings(candidateTarget.runs);
const comparisons = [];
if (base)
  comparisons.push({
    against: "base archive",
    ...compareHostTimings(candidate, base, { threshold, minDeltaMs }),
  });
if (baseline)
  comparisons.push({
    against: baseline,
    ...compareHostTimings(candidate, JSON.parse(readFileSync(baseline, "utf8")), {
      threshold,
      minDeltaMs,
    }),
  });
if (option("write-baseline")) {
  writeFileSync(
    resolve(option("write-baseline")),
    JSON.stringify(
      {
        ...candidate,
        note: "Host benchmark medians from one machine. Compare only against runs on similar hardware.",
        recordedAt: new Date().toISOString().slice(0, 10),
        machine: describeMachine(),
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Saved host timings baseline to ${resolve(option("write-baseline"))}`);
}
const trend = {
  passed: comparisons.every((comparison) => comparison.passed),
  machine: describeMachine(),
  candidate,
  base,
  comparisons,
};
writeFileSync(resolve(output, "trend.json"), JSON.stringify(trend, null, 2) + "\n");
for (const comparison of comparisons)
  console.log(formatComparison(comparison, `Host timings against ${comparison.against}`));
console.log(
  JSON.stringify({
    passed: trend.passed,
    comparisons: comparisons.map(({ against, passed, medianRatio, slower }) => ({
      against,
      passed,
      medianRatio,
      slower,
    })),
    metrics: candidate.metrics,
  }),
);
if (!trend.passed) process.exitCode = 1;
