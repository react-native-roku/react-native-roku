// The lab report: one JSON document and a short text rendering of it, and a
// comparison between two reports. Timing is the focus-change time of each
// labelled journey step, so two runs of the same journeys line up by
// `journey/label`.
import { summarizeSteps } from "./journeys.mjs";

export const reportSchema = "react-native-roku-lab-device/v1";
export const traceSchema = "react-native-roku-lab-trace/v1";

/** Merge the measured steps of a journey run (including repeats) into one summary per label. */
export function journeySummary(result) {
  return {
    name: result.name,
    status: result.status,
    setup: Boolean(result.setup),
    failure: result.failure,
    steps: summarizeSteps(result.steps),
  };
}

/**
 * Build the report document.
 * `trace` is optional. Whatever produced it (the temporary bundle patch today,
 * the renderer's own tracing later) hands over the same shape:
 *   { schema: traceSchema, source, windows: [{ journey, step, iteration, key, commits, structuralCommits, passes, solveMs, planMs, commitMs }], notes: [] }
 */
export function buildReport({
  app,
  build,
  device,
  results,
  consoleCapture,
  startup,
  trace,
  startedAt,
  finishedAt,
  steps,
  failures,
  options,
}) {
  return {
    schema: reportSchema,
    status:
      failures.length || results.some((result) => result.status !== "passed") || !results.length
        ? "failed"
        : "passed",
    startedAt,
    finishedAt,
    app,
    build,
    device,
    options,
    steps,
    journeys: results.map((result) => ({
      ...journeySummary(result),
      description: result.description,
      detail: result.steps,
    })),
    startup: startup ?? null,
    trace: trace ?? null,
    console: consoleCapture
      ? {
          // Application and renderer lines (RNR_*) from after the journeys began, at most 400.
          lines: consoleCapture.lines.slice(0, 400),
        }
      : null,
    failures,
  };
}

const key = (journey, label) => `${journey}/${label}`;

/** Flatten a report to `journey/label -> { n, median, p95, max }` over measured steps. */
export function measurements(report) {
  const flat = new Map();
  for (const journey of report?.journeys ?? [])
    for (const [label, stats] of Object.entries(journey.steps ?? {}))
      flat.set(key(journey.name, label), stats);
  return flat;
}

/**
 * Compare a run with an earlier one. A step is "slower" when its median is at
 * least `ratio` times the earlier median and at least `minDeltaMs` more; "faster"
 * is the mirror. Anything smaller is "same": focus polling over ECP has a floor
 * of tens of milliseconds, so small differences are noise.
 */
export function compareReports(current, previous, { ratio = 1.25, minDeltaMs = 40 } = {}) {
  const now = measurements(current),
    before = measurements(previous);
  const rows = [];
  for (const [name, stats] of now) {
    const old = before.get(name);
    if (!old) {
      rows.push({
        name,
        current: stats.median,
        previous: null,
        deltaMs: null,
        ratio: null,
        status: "new",
      });
      continue;
    }
    const deltaMs = stats.median - old.median;
    const factor = old.median > 0 ? stats.median / old.median : null;
    const status =
      deltaMs >= minDeltaMs && (factor === null || factor >= ratio)
        ? "slower"
        : -deltaMs >= minDeltaMs && (factor === null || factor <= 1 / ratio)
          ? "faster"
          : "same";
    rows.push({
      name,
      current: stats.median,
      previous: old.median,
      deltaMs,
      ratio: factor === null ? null : Number(factor.toFixed(2)),
      status,
    });
  }
  for (const [name, stats] of before)
    if (!now.has(name))
      rows.push({
        name,
        current: null,
        previous: stats.median,
        deltaMs: null,
        ratio: null,
        status: "missing",
      });
  return {
    previous: { startedAt: previous?.startedAt ?? null, build: previous?.build ?? null },
    thresholds: { ratio, minDeltaMs },
    rows,
    regressions: rows.filter((row) => row.status === "slower").map((row) => row.name),
  };
}

const pad = (text, width) => String(text).padEnd(width);
const ms = (value) => (value === null || value === undefined ? "-" : `${value} ms`);

/** A short plain-text report for a terminal or a pull request comment. */
export function renderText(report, comparison) {
  const lines = [];
  const build = report.build ?? {};
  lines.push(`Lab device report: ${report.app?.name ?? "app"} (${report.status})`);
  lines.push(
    `  build ${build.zipSha256?.slice(0, 12) ?? "?"}${build.commit ? `, commit ${build.commit.slice(0, 9)}${build.dirty ? "+changes" : ""}` : ""}${build.traced ? ", traced (bundle patch)" : ""}`,
  );
  if (report.device)
    lines.push(
      `  device ${report.device.modelName ?? report.device.model ?? "?"} firmware ${report.device.firmware ?? "?"}`,
    );
  const startup = report.startup ?? {};
  if (startup.launchToReadyMs) lines.push(`  launch to ready ${startup.launchToReadyMs} ms`);
  if (startup.memory)
    lines.push(
      `  memory at start ${startup.memory.usagePercent}% used, ${startup.memory.availableKb} KB available`,
    );
  lines.push("");
  const rowsByName = new Map((comparison?.rows ?? []).map((row) => [row.name, row]));
  lines.push(
    `${pad("step", 34)}${pad("n", 4)}${pad("median", 11)}${pad("p95", 11)}${pad("max", 11)}${comparison ? "vs previous" : ""}`,
  );
  for (const journey of report.journeys) {
    lines.push(
      `${journey.name}${journey.setup ? " (setup)" : ""}: ${journey.status}${journey.failure ? ` - ${journey.failure}` : ""}`,
    );
    for (const [label, stats] of Object.entries(journey.steps)) {
      const row = rowsByName.get(key(journey.name, label));
      const against = row
        ? row.status === "new"
          ? "new"
          : `${row.deltaMs >= 0 ? "+" : ""}${row.deltaMs} ms (${row.status})`
        : "";
      lines.push(
        `  ${pad(label, 32)}${pad(stats.n, 4)}${pad(ms(stats.median), 11)}${pad(ms(stats.p95), 11)}${pad(ms(stats.max), 11)}${against}`,
      );
    }
  }
  if (comparison) {
    const gone = comparison.rows.filter((row) => row.status === "missing");
    lines.push("");
    lines.push(
      comparison.regressions.length
        ? `Slower than the previous run (>= ${comparison.thresholds.ratio}x and >= ${comparison.thresholds.minDeltaMs} ms): ${comparison.regressions.join(", ")}`
        : `Nothing slower than the previous run (threshold ${comparison.thresholds.ratio}x and ${comparison.thresholds.minDeltaMs} ms).`,
    );
    if (gone.length)
      lines.push(`Not measured this time: ${gone.map((row) => row.name).join(", ")}`);
  }
  if (report.trace?.windows?.length) {
    lines.push("");
    lines.push(`Trace (${report.trace.source}): commits and native passes after each key`);
    for (const window of report.trace.windows)
      lines.push(
        `  ${pad(`${window.journey}/${window.step}`, 32)}${window.commits} commits (${window.structuralCommits} structural), ${window.passes} passes, solve ${window.solveMs} ms, plan ${window.planMs} ms`,
      );
    for (const note of report.trace.notes ?? []) lines.push(`  note: ${note}`);
  }
  const kept = report.console?.lines ?? [];
  if (kept.length) {
    lines.push("");
    lines.push(`App log lines kept: ${kept.length} (see report.json)`);
  }
  if (report.failures.length) {
    lines.push("");
    for (const failure of report.failures) lines.push(`FAIL ${failure}`);
  }
  lines.push("");
  lines.push(
    "Times are from the key request to the first app-ui poll that shows the expected focus (an upper bound; `lowMs` in report.json is the lower bound).",
  );
  return lines.join("\n") + "\n";
}
