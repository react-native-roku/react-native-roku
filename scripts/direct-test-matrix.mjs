import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(
  readFileSync(new URL("./direct-test-planned-only.json", import.meta.url), "utf8"),
);

function firstLine(message) {
  return message?.trim().split("\n")[0] || null;
}

function summarize(report) {
  const files = [];
  const plannedOnly = [];
  for (const result of report.testResults) {
    const file = relative(root, result.name).replaceAll("\\", "/");
    const exclusion = manifest[file];
    if (exclusion && !exclusion.tests && !exclusion.testPatterns) {
      plannedOnly.push({ file, reason: exclusion.reason });
      continue;
    }
    let passed = 0;
    let failed = 0;
    let firstFailure = null;
    const excluded = new Set();
    const patterns = (exclusion?.testPatterns ?? []).map((pattern) => new RegExp(pattern));
    for (const test of result.assertionResults) {
      if (
        exclusion?.tests?.includes(test.title) ||
        patterns.some((pattern) => pattern.test(test.title))
      ) {
        excluded.add(test.title);
      } else if (test.status === "passed") {
        passed++;
      } else if (test.status === "failed") {
        failed++;
        firstFailure ??= firstLine(test.failureMessages[0]) ?? "Test failed without a message";
      }
    }
    if (excluded.size) plannedOnly.push({ file, reason: exclusion.reason, tests: [...excluded] });
    if (result.message || (result.status === "failed" && !result.assertionResults.length)) {
      failed++;
      firstFailure ??= firstLine(result.message) ?? "Test suite failed before reporting assertions";
    }
    if (!excluded.size || passed || failed) files.push({ file, passed, failed, firstFailure });
  }
  return {
    schema: "rnr-direct-test-matrix/v1",
    engine: "direct",
    files: files.sort((a, b) => a.file.localeCompare(b.file)),
    plannedOnly: plannedOnly.sort((a, b) => a.file.localeCompare(b.file)),
  };
}

const { values } = parseArgs({ options: { output: { type: "string" } } });
const output = resolve(values.output ?? ".local/direct-test-matrix.json");
mkdirSync(dirname(output), { recursive: true });
const temporary = mkdtempSync(resolve(dirname(output), ".direct-test-matrix-"));
try {
  const raw = resolve(temporary, "vitest.json");
  const run = spawnSync(
    process.execPath,
    [
      resolve(root, "node_modules/vitest/vitest.mjs"),
      "run",
      "--reporter=json",
      "--outputFile=" + raw,
    ],
    { cwd: root, stdio: "inherit", env: { ...process.env, RNR_TEST_ENGINE: "direct" } },
  );
  if (run.error) throw run.error;
  assert.ok(
    run.status === 0 || run.status === 1,
    `Vitest stopped with ${run.signal ?? run.status}`,
  );
  const report = JSON.parse(readFileSync(raw, "utf8"));
  assert.ok(report.testResults.length, "Vitest did not report any files");
  const matrix = summarize(report);
  const draft = resolve(temporary, "matrix.json");
  writeFileSync(draft, JSON.stringify(matrix, null, 2) + "\n");
  renameSync(draft, output);
  const passed = matrix.files.reduce((total, file) => total + file.passed, 0);
  const failed = matrix.files.reduce((total, file) => total + file.failed, 0);
  console.log(
    `Direct test matrix: ${passed} passed, ${failed} failed, ${matrix.plannedOnly.length} files with planned-only tests (${output})`,
  );
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
