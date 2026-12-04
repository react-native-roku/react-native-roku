import assert from "node:assert/strict";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { recordStandalone } from "./perf-counters/standalone.mjs";
import { printComparison } from "./perf-counters/report.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    reason: { type: "string" },
    engine: { type: "string" },
    extended: { type: "boolean" },
    runtime: { type: "string" },
    workload: { type: "string" },
    journeys: { type: "boolean" },
    "reply-delay-ms": { type: "string" },
  },
});
const [command = "check", ...files] = positionals;
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const json = (report) => JSON.stringify(report, null, 2) + "\n";
const root = resolve(import.meta.dirname, "..");
const reasonLine = (reason) =>
  typeof reason === "string" && reason.trim() && !/[\r\n]/.test(reason);

function printJourneyPair(planned, direct) {
  console.log("TV Reference with late replies (planned/direct)");
  console.log(
    "Journey / phase | JS calls | Visits | Yoga | Writes | Creates | Focus ms | Planned starts/discards",
  );
  for (const [name, phases] of Object.entries(planned.workloads))
    for (const [label, from] of Object.entries(phases)) {
      const to = direct.workloads[name][label];
      const pair = (counter) => from[counter] + "/" + to[counter];
      console.log(
        [
          name + "/" + label,
          ...[
            "jsFunctionCalls",
            "nodeVisits",
            "yogaCalculations",
            "nativeFieldWrites",
            "nativeNodeCreates",
            "focusWaitMs",
          ].map(pair),
          from.preparationsStarted + "/" + from.preparationsDiscarded,
        ].join(" | "),
      );
    }
}

if (command === "compare") {
  assert.ok(
    files.length === 2 && !Object.keys(values).length,
    "Usage: perf:counters compare BEFORE.json AFTER.json",
  );
  if (!printComparison(read(files[0]), read(files[1]))) process.exitCode = 1;
} else {
  assert.deepEqual(files, [], "Unexpected file argument");
  assert.ok(["check", "record", "update"].includes(command), `Unknown command ${command}`);
  const engine = values.engine ?? "planned";
  assert.ok(["planned", "direct"].includes(engine), "Choose --engine=planned or --engine=direct");
  assert.ok(!values.extended || command === "record", "--extended requires record");
  const baselineName =
    engine === "direct" ? "host-counters-direct-baseline.json" : "host-counters-baseline.json";
  const baselinePath = resolve(root, "benchmarks", baselineName);
  const reason = values.reason?.trim();
  if (command === "update")
    assert.ok(reasonLine(reason), "Supply --reason with one line explaining the baseline change");
  else assert.equal(values.reason, undefined, "--reason requires update");
  if (command !== "record")
    assert.ok(
      !values.runtime && !values.workload,
      "Historical runtime and workload overrides require record",
    );
  const delay = values["reply-delay-ms"];
  assert.ok(delay === undefined || values.journeys, "Reply delay requires --journeys");
  assert.ok(delay === undefined || /^\d+$/.test(delay), "Supply a reply delay in milliseconds");
  if (values.journeys && command === "update")
    assert.ok(!values.engine && delay === undefined, "Record both engines with default replies");
  mkdirSync(resolve(root, ".local"), { recursive: true });
  const record = (engine) =>
    recordStandalone({
      runtime: values.runtime && resolve(values.runtime),
      workload: values.workload,
      engine,
      extended: values.extended || engine === "direct",
      journeys: values.journeys,
      replyDelayMs: delay === undefined ? undefined : Number(delay),
    });
  const save = (name, body) => {
    const destination = resolve(root, "benchmarks", name);
    const path = resolve(dirname(destination), `.host-counters-baseline-${process.pid}.json`);
    writeFileSync(path, json({ reason, ...body }), { flag: "wx" });
    renameSync(path, destination);
    console.log("Updated benchmarks/" + name);
  };
  if (values.journeys && (command === "update" || (command === "check" && !values.engine))) {
    const planned = await record("planned");
    const direct = await record("direct");
    printJourneyPair(planned, direct);
    if (command === "update")
      save("host-counters-reference-journeys-baseline.json", { planned, direct });
  } else {
    assert.ok(!values.journeys || command === "record", "Use record for one journey engine");
    const report = await record(engine);
    if (command === "record") process.stdout.write(json(report));
    if (command === "check") {
      const baseline = read(baselinePath);
      assert.ok(reasonLine(baseline.reason), "Expected a one-line reason in the baseline");
      if (!printComparison(baseline, report)) process.exitCode = 1;
    }
    if (command === "update") save(baselineName, report);
  }
}
