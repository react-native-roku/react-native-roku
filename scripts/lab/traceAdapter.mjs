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
const pass = `(globalThis.__rnrPass || 0)`;

/**
 * Each hook finds one place in the compiled renderer with a regular expression
 * that tolerates both readable and minified output (identifiers are captured, not
 * named), and returns the text to put there. `find` must match exactly once.
 * Hooks that are not `required` may be missing; the report says so.
 */
export const hooks = [
  {
    name: "key",
    required: true,
    // The host's key handler: (event) => { if (disposed) return; keys.handle(String(event.key), event.press === true, ...
    find: /(=>\s*\{)(\s*if\s*\(\s*\w+\s*\)\s*return;?\s*\w+\.handle\(\s*String\(\s*(\w+)\.key\s*\)\s*,\s*\3\.press\s*===\s*true)/,
    edit: (m) =>
      `${m[1]}console.log("RNR_K " + ${m[3]}.key + " " + ${m[3]}.press + " " + Date.now());${m[2]}`,
  },
  {
    name: "commit-start",
    required: false,
    find: /prepareForCommit\s*:\s*\(\s*\)\s*=>\s*\{/,
    edit: (m) => `${m[0]}${stamp('"react-commit-start"')}`,
  },
  {
    name: "commit-end",
    required: true,
    // resetAfterCommit(root) { var changes = mutations; mutations = void 0;
    find: /resetAfterCommit\s*\(\s*\w+\s*\)\s*\{\s*(?:var|let|const)\s+(\w+)\s*=\s*(\w+);\s*\2\s*=\s*void 0;/,
    edit: (m) =>
      `${m[0]}${stamp(`"react-commit-end s=" + (${m[1]} && ${m[1]}.structural) + " n=" + (${m[1]} && ${m[1]}.nodes ? ${m[1]}.nodes.size : -1)`)}`,
  },
  {
    name: "solve",
    required: false,
    // var solved = layout.solve();  (one native pass: prepared, solved)
    find: /(?:var|let|const)\s+\w+\s*=\s*\w+\.solve\(\s*\);/,
    edit: (m) =>
      `globalThis.__rnrPass = ${pass} + 1; ${stamp('"prepared-p" + globalThis.__rnrPass')}${m[0]}${stamp('"solved-p" + globalThis.__rnrPass')}`,
  },
  {
    name: "plan",
    required: false,
    // plans.set(tree, plan); const reuse = () => { if (plan.stableGeometry)
    find: /(\w+)\.set\(\s*\w+\s*,\s*(\w+)\s*\);\s*(?:var|let|const)\s+\w+\s*=\s*\(\s*\)\s*=>\s*\{\s*if\s*\(\s*\2\.stableGeometry/,
    edit: (m) =>
      `${stamp(`"planned-p" + globalThis.__rnrPass + " rasters=" + ${m[2]}.rasters.length`)}${m[0]}`,
  },
  {
    name: "after-commit",
    required: false,
    find: /afterCommit\s*\(\s*\w+\s*\)\s*\{(?=\s*\w+\.cancelPrefetch\(\))/,
    edit: (m) => `${m[0]}${stamp('"after-commit"')}`,
  },
];

/** Patch compiled source text. Returns the new text and which hooks applied or were missing. */
export function patchBundleSource(source) {
  let text = source;
  const applied = [],
    missing = [];
  for (const { name, find, edit, required } of hooks) {
    const matches = [...text.matchAll(new RegExp(find.source, "g"))];
    if (matches.length === 1) {
      const [match] = matches;
      text = text.slice(0, match.index) + edit(match) + text.slice(match.index + match[0].length);
      applied.push(name);
    } else if (required)
      throw Error(
        `The trace hook "${name}" matched ${matches.length} places in the compiled renderer, not one. ` +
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
