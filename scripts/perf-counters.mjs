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
  },
});
const [command = "check", ...files] = positionals;
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const json = (report) => JSON.stringify(report, null, 2) + "\n";
const root = resolve(import.meta.dirname, "..");
const reasonLine = (reason) =>
  typeof reason === "string" && reason.trim() && !/[\r\n]/.test(reason);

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
  mkdirSync(resolve(root, ".local"), { recursive: true });
  const report = await recordStandalone({
    runtime: values.runtime && resolve(values.runtime),
    workload: values.workload,
    engine,
    extended: values.extended || engine === "direct",
  });
  if (command === "record") process.stdout.write(json(report));
  if (command === "check") {
    const baseline = read(baselinePath);
    assert.ok(reasonLine(baseline.reason), "Expected a one-line reason in the baseline");
    if (!printComparison(baseline, report)) process.exitCode = 1;
  }
  if (command === "update") {
    const path = resolve(dirname(baselinePath), `.host-counters-baseline-${process.pid}.json`);
    writeFileSync(path, json({ reason, ...report }), { flag: "wx" });
    renameSync(path, baselinePath);
    console.log("Updated benchmarks/" + baselineName);
  }
}
