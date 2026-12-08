// Compare host benchmark timings with a reference run.
//
//   node scripts/host-performance-trend.mjs CURRENT.json REFERENCE.json [--threshold=1.5] [--min-delta-ms=0.1]
//
// Either file may be a full timing report written by the host workload
// (results/timing.json) or a summary written by this module (for example the
// committed benchmarks/host-baseline.json). Exits 1 when a metric got slower
// than the threshold allows.
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { parseArgs } from "node:util";

export const TIMINGS_SCHEMA = "rnr-host-timings/v1";
export const defaultThreshold = 1.5;
// Ratios of tiny timings are mostly noise; a metric must also be this much
// slower in absolute terms before it counts as a regression.
export const defaultMinDeltaMs = 0.1;

const median = (values) => {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = ordered.length >> 1;
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
};

/** Reduce a host workload report to one median per workload and size, pooling both rounds. */
export function summarizeHostTimings(report) {
  if (report?.schema === TIMINGS_SCHEMA) return report;
  if (report?.schema !== "rnr-host-performance/v1" || !Array.isArray(report.results))
    throw Error("Expected a host workload timing report or a host timings summary");
  if (report.diagnostic) throw Error("Diagnostic host runs are too short to compare timings");
  const pooled = new Map();
  for (const row of report.results) {
    if (row.columns?.[0] !== "ms") throw Error(`Unexpected raw columns for ${row.workload}`);
    const metric = `${row.workload}/${row.dataLength ? row.dataLength + "-rows" : row.size}`;
    if (!pooled.has(metric)) pooled.set(metric, []);
    pooled.get(metric).push(...row.raw.map((sample) => sample[0]));
  }
  return {
    schema: TIMINGS_SCHEMA,
    node: report.node,
    samplesPerMetric: Math.min(...[...pooled.values()].map((times) => times.length)),
    metrics: Object.fromEntries(
      [...pooled]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([metric, times]) => [metric, Number(median(times).toFixed(4))]),
    ),
  };
}

/** Merge repeated summaries, keeping each metric's fastest median. */
export function fastestHostTimings(summaries) {
  if (!summaries.length) throw Error("No host timings to merge");
  const [first, ...rest] = summaries.map(summarizeHostTimings);
  const metrics = { ...first.metrics };
  for (const summary of rest)
    for (const [metric, ms] of Object.entries(summary.metrics))
      metrics[metric] = metric in metrics ? Math.min(metrics[metric], ms) : ms;
  return { ...first, runs: summaries.length, metrics };
}

/** Describe the machine a baseline was measured on. */
export function describeMachine() {
  return {
    platform: process.platform,
    arch: process.arch,
    cpu: cpus()[0]?.model?.trim() ?? "unknown",
    cpus: cpus().length,
    node: process.version,
  };
}

/**
 * Compare two summaries. A metric fails when the current median is more than
 * `threshold` times the reference and also more than `minDeltaMs` slower.
 */
export function compareHostTimings(
  current,
  reference,
  { threshold = defaultThreshold, minDeltaMs = defaultMinDeltaMs } = {},
) {
  const now = summarizeHostTimings(current).metrics;
  const before = summarizeHostTimings(reference).metrics;
  const rows = [...new Set([...Object.keys(before), ...Object.keys(now)])].sort().map((metric) => {
    const referenceMs = before[metric],
      currentMs = now[metric];
    if (currentMs === undefined) return { metric, referenceMs, status: "missing" };
    if (referenceMs === undefined) return { metric, currentMs, status: "new" };
    const ratio = referenceMs > 0 ? currentMs / referenceMs : currentMs > 0 ? Infinity : 1;
    const slower = ratio > threshold && currentMs - referenceMs > minDeltaMs;
    return {
      metric,
      referenceMs,
      currentMs,
      ratio: Number(ratio.toFixed(3)),
      status: slower ? "slower" : "ok",
    };
  });
  const compared = rows.filter((row) => row.ratio !== undefined);
  return {
    passed: rows.every((row) => row.status !== "slower"),
    threshold,
    minDeltaMs,
    medianRatio: compared.length
      ? Number(median(compared.map((row) => row.ratio)).toFixed(3))
      : null,
    slower: rows.filter((row) => row.status === "slower").map((row) => row.metric),
    rows,
  };
}

/** Render a comparison as a fixed-width table for logs. */
export function formatComparison(comparison, title) {
  const lines = [
    `${title}: ${comparison.passed ? "ok" : "SLOWER"} (median ratio ${comparison.medianRatio}, ` +
      `fail above ${comparison.threshold}x and +${comparison.minDeltaMs} ms)`,
    "  metric                                   reference ms   current ms   ratio",
  ];
  for (const row of comparison.rows)
    lines.push(
      "  " +
        row.metric.padEnd(40) +
        String(row.referenceMs ?? "-").padStart(13) +
        String(row.currentMs ?? "-").padStart(13) +
        String(row.ratio ?? row.status).padStart(8) +
        (row.status === "slower" ? "  <- slower" : ""),
    );
  return lines.join("\n");
}

export function main(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { threshold: { type: "string" }, "min-delta-ms": { type: "string" } },
  });
  if (positionals.length !== 2) {
    console.error(
      "Usage: node scripts/host-performance-trend.mjs CURRENT.json REFERENCE.json [--threshold=1.5] [--min-delta-ms=0.1]",
    );
    return 2;
  }
  const [current, reference] = positionals.map((path) => JSON.parse(readFileSync(path, "utf8")));
  const comparison = compareHostTimings(current, reference, {
    threshold: Number(values.threshold ?? defaultThreshold),
    minDeltaMs: Number(values["min-delta-ms"] ?? defaultMinDeltaMs),
  });
  console.log(formatComparison(comparison, `${positionals[0]} against ${positionals[1]}`));
  console.log(JSON.stringify({ passed: comparison.passed, slower: comparison.slower }));
  return comparison.passed ? 0 : 1;
}

if (import.meta.main) process.exitCode = main();
