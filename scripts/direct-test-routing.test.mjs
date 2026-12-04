import assert from "node:assert/strict";
import test from "node:test";
import { assertManifestShrinks, auditEngineRuns } from "./direct-test-routing.mjs";

const file = "src/mixed.test.ts";
const manifest = { [file]: { tests: ["planned assertion"], testPatterns: ["^old case [12]$"] } };
const names = ["planned assertion", "public assertion", "old case 1", "old case 2"];

function inventory(engine, states) {
  return [
    {
      file,
      engine,
      tests: names.map((title, id) => ({ title, id, status: states[id] })),
    },
  ];
}

const direct = () => inventory("direct", ["skip", "pass", "skip", "skip"]);
const planned = () => inventory("planned", ["pass", "skip", "pass", "pass"]);
const audit = (manifest, direct, planned) => auditEngineRuns(manifest, [file], direct, planned);

test("requires each mixed-file case to execute exactly once on its assigned engine", () => {
  assert.deepEqual(audit(manifest, direct(), planned()), { direct: 1, planned: 3 });
  const missing = planned();
  missing[0].tests[0].status = "skip";
  assert.throws(() => audit(manifest, direct(), missing), /Planned case did not run/);
  const wrong = direct();
  wrong[0].tests[0].status = "pass";
  assert.throws(() => audit(manifest, wrong, planned()), /Planned case ran under direct/);
  const noDirect = direct();
  noDirect[0].tests[1].status = "skip";
  assert.throws(() => audit(manifest, noDirect, planned()), /Direct case did not run/);
  const wrongFileEngine = planned();
  wrongFileEngine[0].engine = "direct";
  assert.throws(() => audit(manifest, direct(), wrongFileEngine), /Wrong engine/);
});

test("rejects missing files, exact cases, and pattern matches", () => {
  assert.throws(() => audit(manifest, direct(), []), /collected different tests/);
  for (const key of ["tests", "testPatterns"]) {
    const stale = { [file]: { ...manifest[file], [key]: ["absent"] } };
    assert.throws(() => audit(stale, direct(), planned()), /Missing planned (case|pattern)/);
  }
  assert.throws(
    () => audit({ ...manifest, "src/absent.test.ts": {} }, direct(), planned()),
    /file was not collected/,
  );
  assert.throws(
    () => auditEngineRuns(manifest, [file, "src/another.test.ts"], direct(), planned()),
    /did not report every discovered file/,
  );
});

test("the planned-only manifest may shrink without moving new cases to planned", () => {
  assert.doesNotThrow(() => assertManifestShrinks(manifest, { [file]: { tests: ["old case 1"] } }));
  assert.doesNotThrow(() => assertManifestShrinks({ [file]: {} }, manifest));
  assert.throws(() => assertManifestShrinks(manifest, { [file]: {} }), /widened/);
  assert.throws(
    () => assertManifestShrinks(manifest, { [file]: { tests: ["public assertion"] } }),
    /added/,
  );
  assert.throws(
    () => assertManifestShrinks(manifest, { [file]: { testPatterns: ["^old case .+$"] } }),
    /added a pattern/,
  );
  assert.throws(() => assertManifestShrinks({}, manifest), /added a file/);
});
