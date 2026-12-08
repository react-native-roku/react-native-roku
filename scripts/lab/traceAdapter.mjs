import { execFileSync } from "node:child_process";
import { traceSchema } from "./report.mjs";

export const traceMarkers = [
  "RNR_K ",
  "RNR_T react-commit-end",
  "RNR_COST raster",
  "RNR_COST font",
  "RNR_COST yoga",
  "RNR_COST jsInput",
];

/** A supplied ZIP must already contain the built-in trace sites. Preserve its bytes and checksum. */
export function verifyTracedZip(zip) {
  const source = execFileSync("unzip", ["-p", zip, "source/compiled/index.js"], {
    encoding: "utf8",
    maxBuffer: 128 << 20,
  });
  const missing = traceMarkers.filter((marker) => !source.includes(marker));
  if (missing.length)
    throw Error(
      `Build this ZIP with perfTrace or RNR_PERF_TRACE=1. Missing markers: ${missing.join(", ")}`,
    );
}

/** Turn kept console lines into events on the device clock. */
export function parseTraceLines(lines) {
  const events = [];
  for (const raw of lines) {
    const text = typeof raw === "string" ? raw : raw.text;
    const key = /RNR_K (\S+) (true|false) (\d{13})\s*$/.exec(text);
    if (key) {
      events.push({ at: Number(key[3]), kind: "key", key: key[1], down: key[2] === "true" });
      continue;
    }
    const cost = /RNR_COST (raster|font|yoga|jsInput|jsFactory) (\d{13}) (\d{13})\s*$/.exec(text);
    if (cost && Number(cost[3]) >= Number(cost[2])) {
      events.push({ at: Number(cost[2]), until: Number(cost[3]), kind: "cost", name: cost[1] });
      continue;
    }
    const tag = /RNR_T (.*?) (\d{13})\s*$/.exec(text);
    if (tag) events.push({ at: Number(tag[2]), kind: "mark", name: tag[1] });
  }
  return events.sort((a, b) => a.at - b.at);
}

/**
 * Per key press: what React and the native passes did before the next press.
 * `marks` are the runner's key presses in order ({ journey, step, iteration, key }).
 * The nth key-down event on the device is paired with the nth mark; if the
 * counts differ the windows are still produced and a note says so.
 */
export function traceWindows(events, marks, { maxWindowMs = 16000 } = {}) {
  const downs = events.filter((event) => event.kind === "key" && event.down);
  const notes = [];
  if (downs.length !== marks.length)
    notes.push(
      `${downs.length} key events on the device for ${marks.length} key presses sent; windows are paired in order`,
    );
  const windows = [];
  downs.forEach((down, index) => {
    const mark = marks[index];
    if (!mark) return;
    const end = Math.min(downs[index + 1]?.at ?? Infinity, down.at + maxWindowMs);
    const inside = events.filter(
      (event) => event.kind === "mark" && event.at >= down.at && event.at < end,
    );
    const commitEnds = inside.filter((event) => event.name.startsWith("react-commit-end"));
    const passes = new Map();
    for (const event of inside) {
      const found = /^(prepared|solved|planned)-p(\d+)/.exec(event.name);
      if (found) passes.set(found[2], { ...passes.get(found[2]), [found[1]]: event.at });
    }
    const sum = (from, to) =>
      [...passes.values()].reduce(
        (total, pass) =>
          pass[from] !== undefined && pass[to] !== undefined
            ? total + pass[to] - pass[from]
            : total,
        0,
      );
    // A commit's React work runs from its start mark to its end mark.
    const starts = inside.filter((event) => event.name === "react-commit-start");
    const commitMs = commitEnds.reduce(
      (total, endEvent, at) => (starts[at] ? total + endEvent.at - starts[at].at : total),
      0,
    );
    // Concurrent native waits overlap. Report their wall-clock union for each category.
    const costMs = {};
    const last = {};
    for (const event of events) {
      if (event.kind !== "cost" || event.until <= down.at || event.at >= end) continue;
      const until = Math.min(event.until, end);
      const from = Math.max(event.at, down.at, last[event.name] ?? 0);
      costMs[event.name] = (costMs[event.name] ?? 0) + Math.max(0, until - from);
      last[event.name] = Math.max(last[event.name] ?? 0, until);
    }
    windows.push({
      costMs,
      journey: mark.journey,
      step: mark.step,
      iteration: mark.iteration,
      key: mark.key,
      commits: commitEnds.length,
      structuralCommits: commitEnds.filter((event) => event.name.includes("s=true")).length,
      passes: passes.size,
      solveMs: sum("prepared", "solved"),
      planMs: sum("solved", "planned"),
      commitMs,
    });
  });
  return { schema: traceSchema, source: "built-in renderer", windows, notes };
}
