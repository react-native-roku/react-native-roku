import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const plannedOnlyManifestPath = fileURLToPath(
  new URL("./direct-test-planned-only.json", import.meta.url),
);

export function readPlannedOnlyManifest() {
  return JSON.parse(readFileSync(plannedOnlyManifestPath, "utf8"));
}

export function wholePlannedFile(entry) {
  return !!entry && !entry.tests && !entry.testPatterns;
}

export function plannedOnlyTest(entry, title) {
  return (
    wholePlannedFile(entry) ||
    !!entry?.tests?.includes(title) ||
    !!entry?.testPatterns?.some((pattern) => new RegExp(pattern).test(title))
  );
}

export function assertManifestShrinks(before, after) {
  for (const [file, entry] of Object.entries(after)) {
    const previous = Object.hasOwn(before, file) && before[file];
    assert.ok(previous, `Planned-only manifest added a file: ${file}`);
    if (wholePlannedFile(previous)) continue;
    assert.ok(!wholePlannedFile(entry), `Planned-only manifest widened to a whole file: ${file}`);
    for (const title of entry.tests ?? [])
      assert.ok(plannedOnlyTest(previous, title), `Planned-only manifest added ${file} > ${title}`);
    for (const pattern of entry.testPatterns ?? [])
      assert.ok(
        previous.testPatterns?.includes(pattern),
        `Planned-only manifest added a pattern in ${file}: ${pattern}`,
      );
  }
}

function indexRun(files, engine) {
  const index = new Map();
  for (const file of files) {
    assert.equal(file.engine, engine, `Wrong engine for ${file.file}`);
    assert.ok(!index.has(file.file), `Duplicate ${engine} inventory for ${file.file}`);
    index.set(file.file, file.tests);
  }
  return index;
}

const executed = (status) => status === "pass" || status === "fail";

export function auditEngineRuns(manifest, expectedFiles, directFiles, plannedFiles) {
  const direct = indexRun(directFiles, "direct");
  const planned = indexRun(plannedFiles, "planned");
  assert.ok(expectedFiles.length, "Vitest discovered no test files");
  assert.deepEqual(
    new Set(direct.keys()),
    new Set(expectedFiles),
    "Direct Vitest did not report every discovered file",
  );
  for (const file of planned.keys())
    assert.ok(Object.hasOwn(manifest, file), `Unexpected planned Vitest file: ${file}`);
  for (const [file, entry] of Object.entries(manifest)) {
    const tests = direct.get(file);
    assert.ok(tests?.length, `Planned-only manifest file was not collected: ${file}`);
    assert.deepEqual(
      planned.get(file)?.map(({ id, title }) => [id, title]),
      tests.map(({ id, title }) => [id, title]),
      `Engines collected different tests in ${file}`,
    );
    for (const title of entry.tests ?? [])
      assert.ok(
        tests.some((test) => test.title === title),
        `Missing planned case: ${file} > ${title}`,
      );
    for (const pattern of entry.testPatterns ?? []) {
      const regex = new RegExp(pattern);
      assert.ok(
        tests.some((test) => regex.test(test.title)),
        `Missing planned pattern: ${file} > ${pattern}`,
      );
    }
    assert.ok(
      tests.some((test) => plannedOnlyTest(entry, test.title)),
      `Planned-only manifest has no cases in ${file}`,
    );
  }

  const counts = { direct: 0, planned: 0 };
  for (const [file, tests] of direct) {
    const plannedRun = new Map(planned.get(file)?.map((test) => [test.id, test]));
    for (const test of tests) {
      const plannedTest = plannedRun.get(test.id);
      const expectedEngine = plannedOnlyTest(manifest[file], test.title) ? "planned" : "direct";
      const name = file + " > " + test.title;
      if (expectedEngine === "planned") {
        assert.ok(!executed(test.status), `Planned case ran under direct: ${name}`);
        assert.ok(executed(plannedTest?.status), `Planned case did not run: ${name}`);
      } else {
        assert.ok(!executed(plannedTest?.status), `Direct case ran under planned: ${name}`);
        assert.ok(executed(test.status), `Direct case did not run: ${name}`);
      }
      counts[expectedEngine]++;
    }
  }
  return counts;
}
