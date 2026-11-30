// TEMPORARY ADAPTER. Built-in tracing in the renderer will replace this file.
//
// Until then, per-key commit and native-pass timings come from patching the
// built channel: this reads `source/compiled/index.js` in a channel ZIP, inserts
// `console.log` calls at known places in the renderer's compiled output, and
// repacks it. It depends on the exact text of that output, so each insertion is
// optional and the report says which ones applied. A trace run measures a
// patched build, not the shipped one: compare traced runs with traced runs.
//
// The report reads a normalized trace (see report.mjs, `traceSchema`), not this
// file's log format. A built-in tracer only has to produce `windows` of the
// same shape.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { traceSchema } from "./report.mjs";

const stamp = (tag) => `console.log("RNR_T " + ${tag} + " " + Date.now());`;

/** [name, old text, new text, required]. Each `old` must occur exactly once. */
export const hooks = [
  [
    "key",
    "  const onKeyEvent = (event) => {\n    if (disposed)\n      return;",
    '  const onKeyEvent = (event) => {\n    console.log("RNR_K " + event.key + " " + event.press + " " + Date.now());\n    if (disposed)\n      return;',
    true,
  ],
  [
    "commit-start",
    "    prepareForCommit: () => {\n      mutations = {",
    `    prepareForCommit: () => {\n      ${stamp('"react-commit-start"')}\n      mutations = {`,
    false,
  ],
  [
    "commit-end",
    "    resetAfterCommit(root) {\n      var changes = mutations;\n      mutations = void 0;",
    `    resetAfterCommit(root) {\n      var changes = mutations;\n      mutations = void 0;\n      ${stamp('"react-commit-end s=" + (changes && changes.structural) + " n=" + (changes && changes.nodes ? changes.nodes.size : -1)')}`,
    true,
  ],
  [
    "pass",
    "      var traced = traceFirstCommit;\n      traceFirstCommit = false;",
    `      var traced = false; var passId = globalThis.__rnrPass = (globalThis.__rnrPass || 0) + 1; ${stamp('"pass-" + passId + " changes=" + (changes ? changes.size : "all")')}\n      traceFirstCommit = false;`,
    false,
  ],
  [
    "solve",
    "        var solved = layout.solve();\n",
    `        ${stamp('"prepared-p" + passId')}\n        var solved = layout.solve();\n        ${stamp('"solved-p" + passId')}\n`,
    false,
  ],
  [
    "plan",
    "        plans.set(tree, plan);\n        var reuse = () => {",
    `        ${stamp('"planned-p" + passId + " rasters=" + plan.rasters.length + " local=" + !!plan.local')}\n        plans.set(tree, plan);\n        var reuse = () => {\n          ${stamp('"rasters-done-p" + passId')}`,
    false,
  ],
  [
    "after-commit",
    "afterCommit(tree) {\n      focus.cancelPrefetch();",
    `afterCommit(tree) {\n      ${stamp('"after-commit"')}\n      focus.cancelPrefetch();`,
    false,
  ],
];

/** Patch compiled source text. Returns the new text and which hooks applied or were missing. */
export function patchBundleSource(source) {
  let text = source;
  const applied = [],
    missing = [];
  for (const [name, from, to, required] of hooks) {
    const count = text.split(from).length - 1;
    if (count === 1) {
      text = text.replace(from, () => to);
      applied.push(name);
    } else if (required)
      throw Error(
        `The trace hook "${name}" matched ${count} places in the compiled renderer, not one. ` +
          "The bundle changed; update scripts/lab/traceAdapter.mjs or wait for built-in tracing.",
      );
    else missing.push(name);
  }
  return { text, applied, missing };
}

/** Write a patched copy of a channel ZIP. Returns the hooks that applied. */
export function patchChannelZip(zipPath, outputZip, { workDirectory } = {}) {
  const work = mkdtempSync(join(workDirectory ?? dirname(resolve(outputZip)), ".trace-"));
  try {
    execFileSync("unzip", ["-q", resolve(zipPath), "-d", work]);
    const file = join(work, "source/compiled/index.js");
    const { text, applied, missing } = patchBundleSource(readFileSync(file, "utf8"));
    writeFileSync(file, text);
    mkdirSync(dirname(resolve(outputZip)), { recursive: true });
    rmSync(resolve(outputZip), { force: true });
    execFileSync("zip", ["-qr", "-X", resolve(outputZip), "."], { cwd: work });
    return { applied, missing };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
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
    windows.push({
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
  return { schema: traceSchema, source: "bundle-patch (temporary adapter)", windows, notes };
}
