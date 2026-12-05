import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { payloadResolutions } from "./perf-counters/payload-bytes.mjs";
import { recordStandalone } from "./perf-counters/standalone.mjs";
import {
  directGateCounters,
  journeyCapsFromReport,
  printComparison,
  printJourneyComparison,
} from "./perf-counters/report.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    reason: { type: "string" },
    engine: { type: "string" },
    extended: { type: "boolean" },
    runtime: { type: "string" },
    workload: { type: "string" },
    journeys: { type: "boolean" },
    "payload-bytes": { type: "boolean" },
    resolution: { type: "string" },
    "reply-delay-ms": { type: "string" },
  },
});
const [command = "check", ...files] = positionals;
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const json = (report) => JSON.stringify(report, null, 2) + "\n";
const root = resolve(import.meta.dirname, "..");
const reasonLine = (reason) =>
  typeof reason === "string" && reason.trim() && !/[\r\n]/.test(reason);
const journeyCapsName = "host-counters-reference-journey-caps.json";
const directBaselineName = "host-counters-direct-baseline.json";

function printJourneyPair(planned, direct) {
  const payload = planned.payloadBytes;
  const resolution = payload ? ` at ${payload.uiResolution.height}p` : "";
  console.log(`TV Reference with late replies${resolution} (planned/direct)`);
  if (payload) assert.deepEqual(payload.uiResolution, direct.payloadBytes.uiResolution);
  console.log(
    "Journey / phase | JS calls | Visits | Yoga | Writes | Creates | Focus ms | Planned starts/discards" +
      (payload ? " | Focus table B | Native string B | Native structured B" : ""),
  );
  for (const [name, phases] of Object.entries(planned.workloads))
    for (const [label, from] of Object.entries(phases)) {
      const to = direct.workloads[name][label];
      const pair = (counter) => from[counter] + "/" + to[counter];
      const bytes = payload?.workloads[name][label];
      const toBytes = direct.payloadBytes?.workloads[name][label];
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
          ...(bytes
            ? ["focusTableBytes", "nativeStringBytes", "nativeStructuredBytes"].map(
                (key) => bytes[key] + "/" + toBytes[key],
              )
            : []),
        ].join(" | "),
      );
    }
}

if (command === "gate-direct") {
  assert.ok(!files.length && !Object.keys(values).length, "Usage: perf:counters gate-direct");
  mkdirSync(resolve(root, ".local"), { recursive: true });
  const standalone = read(resolve(root, "benchmarks", directBaselineName));
  const reference = read(resolve(root, "benchmarks", journeyCapsName));
  assert.equal(standalone.engine, "direct", "Expected a direct counter baseline");
  console.log("Direct host counter gate");
  const host = await recordStandalone({ engine: "direct" });
  if (!printComparison(standalone, host, directGateCounters)) process.exitCode = 1;
  console.log("Direct TV Reference journey gate");
  const journeys = await recordStandalone({ engine: "direct", journeys: true });
  if (!printJourneyComparison(reference, journeys)) process.exitCode = 1;
} else if (command === "compare") {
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
  const baselineName = engine === "direct" ? directBaselineName : "host-counters-baseline.json";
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
  const payload = values["payload-bytes"];
  assert.ok(
    !payload || (values.journeys && command !== "update"),
    "Payload reporting requires --journeys with check or record",
  );
  const resolution = values.resolution;
  assert.ok(
    resolution === undefined || (payload && Object.hasOwn(payloadResolutions, resolution)),
    "With --payload-bytes, choose --resolution=720p or --resolution=1080p",
  );
  if (values.journeys && command === "update")
    assert.ok(
      !values.engine && delay === undefined,
      "Record the direct journey with default replies",
    );
  mkdirSync(resolve(root, ".local"), { recursive: true });
  const record = (engine, display = resolution ?? "1080p") =>
    recordStandalone({
      runtime: values.runtime && resolve(values.runtime),
      workload: values.workload,
      engine,
      extended: values.extended || engine === "direct",
      journeys: values.journeys,
      replyDelayMs: delay === undefined ? undefined : Number(delay),
      payloadResolution: payload ? payloadResolutions[display] : undefined,
    });
  const save = (name, body) => {
    const destination = resolve(root, "benchmarks", name);
    if (body.engine === "direct" && existsSync(destination)) {
      const previous = read(destination);
      assert.ok(
        printComparison(previous, body, directGateCounters),
        "Direct counter limits can only tighten",
      );
    }
    const path = resolve(dirname(destination), `.host-counters-baseline-${process.pid}.json`);
    writeFileSync(path, json({ reason, ...body }), { flag: "wx" });
    renameSync(path, destination);
    console.log("Updated benchmarks/" + name);
  };
  if (values.journeys && command === "update") {
    const direct = await record("direct");
    const previous = read(resolve(root, "benchmarks", journeyCapsName));
    assert.ok(
      printJourneyComparison(previous, direct),
      "Direct journey counter limits can only tighten",
    );
    save(journeyCapsName, journeyCapsFromReport(direct));
  } else if (values.journeys && command === "check" && !values.engine) {
    const resolutions = payload && !resolution ? Object.keys(payloadResolutions) : [resolution];
    for (const display of resolutions) {
      const planned = await record("planned", display);
      const direct = await record("direct", display);
      printJourneyPair(planned, direct);
    }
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
