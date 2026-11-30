import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReport,
  compareReports,
  measurements,
  renderText,
  traceSchema,
} from "../scripts/lab/report.mjs";
import {
  hooks,
  parseTraceLines,
  patchBundleSource,
  traceWindows,
} from "../scripts/lab/traceAdapter.mjs";
import { createLineKeeper, redactConsoleLine } from "../scripts/lab/timedConsole.mjs";
import { minified, readable } from "./lab-sample-bundle.mjs";

const result = (name, steps, extra = {}) => ({
  name,
  description: "",
  status: "passed",
  setup: false,
  failure: null,
  steps,
  ...extra,
});
const measured = (label, ...times) =>
  times.map((ms, index) => ({ iteration: index + 1, index: 1, label, status: "passed", ms }));

const report = (results, extra = {}) =>
  buildReport({
    app: { name: "TvReference" },
    build: { zipSha256: "a".repeat(64), commit: "b".repeat(40), dirty: false },
    device: { modelName: "Roku Ultra", firmware: "15.0.4" },
    results,
    consoleCapture: null,
    trace: null,
    startedAt: "2026-11-30T12:00:00.000Z",
    finishedAt: "2026-11-30T12:01:00.000Z",
    startup: { launchToReadyMs: 3100, memory: { availableKb: 687156, usagePercent: 4 } },
    steps: [{ name: "launch channel", status: "passed", ms: 4000, launchToReadyMs: 3100 }],
    failures: [],
    options: {},
    ...extra,
  });

test("the report summarizes each labelled step and fails when a journey or the run failed", () => {
  const ok = report(
    [result("open-back", [...measured("open", 300, 320, 340), ...measured("back", 100)])].map(
      withSummary,
    ),
  );
  assert.equal(ok.schema, "react-native-roku-lab-device/v1");
  assert.equal(ok.status, "passed");
  assert.deepEqual(ok.journeys[0].steps.open, { n: 3, min: 300, median: 320, p95: 340, max: 340 });
  assert.equal(report([]).status, "failed", "no journey means nothing was shown");
  assert.equal(
    report([withSummary(result("x", [], { status: "failed", failure: "stuck" }))]).status,
    "failed",
  );
  assert.equal(
    report([withSummary(result("x", measured("a", 1)))], {
      failures: ["The debug console reported 1 error line(s)"],
    }).status,
    "failed",
  );
});

function withSummary(value) {
  // The runner adds the summary; the report reads `steps` from it.
  return value;
}

test("comparison marks a step slower only past both the ratio and the minimum delta", () => {
  const before = report([
    result("j", [
      ...measured("open", 300, 300),
      ...measured("tiny", 10, 10),
      ...measured("gone", 50),
    ]),
  ]);
  const now = report([
    result("j", [
      ...measured("open", 420, 420),
      ...measured("tiny", 30, 30),
      ...measured("fresh", 60),
    ]),
  ]);
  const comparison = compareReports(now, before);
  const byName = Object.fromEntries(comparison.rows.map((row) => [row.name, row]));
  assert.equal(byName["j/open"].status, "slower");
  assert.equal(byName["j/open"].deltaMs, 120);
  assert.equal(byName["j/open"].ratio, 1.4);
  assert.equal(byName["j/tiny"].status, "same", "3x but only 20 ms: below the noise floor");
  assert.equal(byName["j/fresh"].status, "new");
  assert.equal(byName["j/gone"].status, "missing");
  assert.deepEqual(comparison.regressions, ["j/open"]);
  const faster = compareReports(before, now);
  assert.equal(
    Object.fromEntries(faster.rows.map((row) => [row.name, row]))["j/open"].status,
    "faster",
  );
  assert.deepEqual(faster.regressions, []);
  assert.equal(measurements(now).get("j/open").median, 420);
});

test("the text report lines up steps, the comparison and the trace", () => {
  const before = report([result("j", measured("open", 300, 300))]);
  const trace = {
    schema: traceSchema,
    source: "bundle-patch (temporary adapter)",
    windows: [
      {
        journey: "j",
        step: "open",
        iteration: 1,
        key: "Select",
        commits: 3,
        structuralCommits: 1,
        passes: 2,
        solveMs: 12,
        planMs: 5,
        commitMs: 40,
      },
    ],
    notes: ['hook "plan" was not found in this build, so its numbers are missing'],
  };
  const now = report([result("j", measured("open", 450, 460))], { trace });
  const text = renderText(now, compareReports(now, before));
  assert.match(text, /Lab device report: TvReference \(passed\)/);
  assert.match(text, /device Roku Ultra firmware 15\.0\.4/);
  assert.match(text, /launch to ready 3100 ms/);
  assert.match(text, /memory at start 4% used, 687156 KB available/);
  assert.match(text, /open\s+2\s+455 ms\s+460 ms\s+460 ms\s+\+155 ms \(slower\)/);
  assert.match(text, /Slower than the previous run .*: j\/open/);
  assert.match(text, /j\/open\s+3 commits \(1 structural\), 2 passes, solve 12 ms, plan 5 ms/);
  assert.match(text, /note: hook "plan" was not found/);
  assert.doesNotMatch(renderText(now, null), /vs previous/);
});

test("trace hooks apply once each, in readable and in minified output, and a missing optional hook is reported, not fatal", () => {
  for (const [shape, bundle] of [
    ["minified", minified],
    ["readable", readable],
  ]) {
    const patched = patchBundleSource(bundle);
    assert.deepEqual(
      patched.applied,
      hooks.map(({ name }) => name),
      shape,
    );
    assert.match(patched.text, /console\.log\("RNR_K " \+ (?:oe|event)\.key/, shape);
    assert.match(
      patched.text,
      /"RNR_T " \+ "react-commit-end s=" \+ \(\w+ && \w+\.structural\)/,
      shape,
    );
    assert.match(patched.text, /"prepared-p" \+ globalThis\.__rnrPass/, shape);
    assert.match(
      patched.text,
      /"planned-p" \+ globalThis\.__rnrPass \+ " rasters=" \+ \w+\.rasters\.length/,
      shape,
    );
  }
  const partial = patchBundleSource(
    minified.replace("var lt=()=>{if(Ue.stableGeometry)", "var lt=()=>{if(Ue.other)"),
  );
  assert.deepEqual(partial.missing, ["plan"]);
  assert.ok(partial.applied.includes("key"));

  assert.throws(
    () => patchBundleSource(minified.replace("press===true", "press===1")),
    /trace hook "key" matched 0 places/,
  );
  assert.throws(() => patchBundleSource(minified + "\n" + minified), /matched 2 places/);
});

test("trace lines become per-key windows of commits and native passes", () => {
  const base = 1700000000000;
  const T = (name, at) => `[TS]: RNR_T ${name} ${base + at}`;
  const K = (key, press, at) => `[TS]: RNR_K ${key} ${press} ${base + at}`;
  const lines = [
    K("OK", true, 1000),
    T("react-commit-start", 1005),
    T("react-commit-end s=true n=40", 1030),
    T("pass-1 changes=40", 1031),
    T("prepared-p1", 1032),
    T("solved-p1", 1050),
    T("planned-p1 rasters=2 local=false", 1060),
    T("react-commit-start", 1100),
    T("react-commit-end s=false n=2", 1110),
    K("OK", false, 1120),
    K("back", true, 2000),
    T("react-commit-end s=false n=3", 2040),
    "ordinary line",
  ];
  const events = parseTraceLines(lines.map((text) => ({ t: 0, text })));
  assert.equal(events.filter((event) => event.kind === "key").length, 3);
  const trace = traceWindows(events, [
    { journey: "open-back", step: "open", iteration: 1, key: "Select" },
    { journey: "open-back", step: "back", iteration: 1, key: "Back" },
  ]);
  assert.equal(trace.schema, traceSchema);
  assert.deepEqual(trace.notes, []);
  const [open, back] = trace.windows;
  assert.deepEqual(
    [open.commits, open.structuralCommits, open.passes, open.solveMs, open.planMs, open.commitMs],
    [2, 1, 1, 18, 10, 35],
  );
  assert.equal(back.commits, 1);
  assert.equal(back.step, "back");

  const short = traceWindows(events, [{ journey: "j", step: "s", iteration: 1, key: "Select" }]);
  assert.match(short.notes[0], /2 key events on the device for 1 key presses sent/);
});

test("kept console lines are stamped, filtered and redacted", () => {
  let clock = 100;
  const keeper = createLineKeeper({ now: () => (clock += 5) });
  keeper.write(
    Buffer.from(
      "noise\r\n[TS]: RNR_TV_WAVE details item-0-0\n[TS]: RNR_X token=abc123 http://secret.example/x\nBRIGHTSCR",
    ),
  );
  keeper.write(Buffer.from("IPT: ERROR: Runtime Error. boom\npartial RNR_END"));
  keeper.end();
  assert.deepEqual(
    keeper.lines.map((line) => line.text),
    [
      "[TS]: RNR_TV_WAVE details item-0-0",
      "[TS]: RNR_X token=[redacted] [url omitted]",
      "BRIGHTSCRIPT: ERROR: Runtime Error. boom",
      "partial RNR_END",
    ],
  );
  assert.deepEqual(
    keeper.lines.map((line) => line.t),
    [105, 110, 115, 120],
  );
  assert.equal(redactConsoleLine("Bearer abc.def"), "Bearer [redacted]");
});
