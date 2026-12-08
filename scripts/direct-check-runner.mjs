import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { VitestTestRunner } from "vitest/runners";
import { plannedOnlyTest, readPlannedOnlyManifest } from "./direct-test-routing.mjs";

const manifest = readPlannedOnlyManifest();
const engine =
  typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" && __RNR_EXPERIMENT_DIRECT_COMMIT__
    ? "direct"
    : "planned";
assert.equal(
  engine,
  process.env.RNR_TEST_ENGINE,
  "Vitest routing disagrees with the engine define",
);

function route(suite, entry) {
  for (const task of suite.tasks) {
    if (task.type === "suite") {
      route(task, entry);
    } else if (plannedOnlyTest(entry, task.name) !== (engine === "planned")) {
      task.mode = "skip";
    }
  }
  if (suite.tasks.length && suite.tasks.every((task) => task.mode === "skip")) suite.mode = "skip";
}

function cases(suite) {
  return suite.tasks.flatMap((task) =>
    task.type === "suite"
      ? cases(task)
      : [{ id: task.id, title: task.name, status: task.result?.state }],
  );
}

export default class DirectCheckRunner extends VitestTestRunner {
  onBeforeRunFiles(files) {
    for (const file of files) route(file, manifest[file.name]);
  }

  onAfterRunFiles(files) {
    for (const file of files) {
      const output = join(process.env.RNR_TEST_ROUTING_DIR, engine, file.name + ".json");
      mkdirSync(dirname(output), { recursive: true });
      writeFileSync(output, JSON.stringify({ file: file.name, engine, tests: cases(file) }), {
        flag: "wx",
      });
    }
    super.onAfterRunFiles();
  }
}
