import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { deviceRecordProblems, deviceRecordSchema } from "./deviceRecords.mjs";
import { RokuUserError } from "./errors.mjs";
import { writeDeviceRecord } from "../scripts/write-device-record.mjs";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const write = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value, null, 2));
};
const device = { model: "4850X", firmware: "16.0.4" };

/** A package with two adapter modules, a released archive, its evidence and a tour run. */
function fixture({ checks = { a: "PASS one", b: "FAIL two" }, edit = {} } = {}) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-device-record-"));
  write(resolve(root, "compatibility/registry.json"), {
    modules: { "lib-a": { device: "pending" }, "lib-b": { device: "pending" } },
    deviceJourneys: {
      tour: { screen: "adapters", checks: { a: "lib-a", b: "lib-b" }, ...edit.journey },
    },
  });
  const archive = resolve(root, "work/react-native-roku.tgz");
  write(archive, "released archive");
  const archiveSha256 = sha("released archive");
  const evidence = resolve(root, "work/device.json");
  write(evidence, {
    schema: "react-native-roku-device-evidence/v1",
    deviceQualified: true,
    sourceCommit: "c".repeat(40),
    artifactSha256: edit.evidenceArchive ?? archiveSha256,
    version: "1.0.0-rc.9",
    device,
  });
  const build = resolve(root, "work/build");
  write(resolve(build, "inputs.json"), {
    archiveSha256: edit.buildArchive ?? archiveSha256,
    zipSha256: sha("tour zip"),
    screen: edit.screen ?? "adapters",
  });
  const run = resolve(root, "work/run");
  write(resolve(run, "identity.json"), {
    sha256: sha("tour zip"),
    rollbackSha256: sha("rollback"),
    ...device,
    ...edit.identity,
  });
  write(resolve(run, "restoration.json"), {
    sha256: sha("rollback"),
    installed: true,
    playbackClosed: true,
  });
  const passed = Object.values(checks).every((value) => value.startsWith("PASS"));
  write(resolve(run, "journey/summary.json"), { sha256: sha("tour zip"), checks, passed });
  const registry = () =>
    JSON.parse(readFileSync(resolve(root, "compatibility/registry.json"), "utf8"));
  return {
    root,
    registry,
    options: {
      evidence,
      archive,
      journeys: [`tour,${build},${run}`],
      now: () => new Date("2026-11-30T00:00:00Z"),
    },
  };
}

function withFixture(options, body) {
  const value = fixture(options);
  try {
    body(value);
  } finally {
    rmSync(value.root, { recursive: true, force: true });
  }
}

test("a module whose checks passed points at the record; a failed one stays pending", () =>
  withFixture({}, ({ root, registry, options }) => {
    const { path, record, changed } = writeDeviceRecord(root, options);
    assert.equal(path, "compatibility/device-records/1.0.0-rc.9.json");
    assert.deepEqual(JSON.parse(readFileSync(resolve(root, path), "utf8")), record);
    assert.equal(record.schema, deviceRecordSchema);
    assert.equal(record.sourceCommit, "c".repeat(40));
    assert.deepEqual(record.modules, { "lib-a": ["tour:a"] });
    assert.deepEqual(record.failed, { "lib-b": ["tour:b FAIL two"] });
    assert.deepEqual(record.journeys[0].checks, { a: "PASS one", b: "FAIL two" });
    assert.deepEqual(changed, ["lib-a"]);
    const modules = registry().modules;
    assert.deepEqual(modules["lib-a"].device, { release: "1.0.0-rc.9", record: path });
    assert.equal(modules["lib-b"].device, "pending");
    assert.deepEqual(deviceRecordProblems(root, registry(), "lib-a"), []);
    assert.deepEqual(deviceRecordProblems(root, registry(), "lib-b"), []);
  }));

test("a later failure of the same release puts the module back to pending", () =>
  withFixture({}, ({ root, registry, options }) => {
    writeDeviceRecord(root, options);
    write(resolve(options.journeys[0].split(",")[2], "journey/summary.json"), {
      sha256: sha("tour zip"),
      checks: { a: "FAIL now", b: "PASS two" },
      passed: false,
    });
    const { changed } = writeDeviceRecord(root, options);
    assert.deepEqual(changed.sort(), ["lib-a", "lib-b"]);
    assert.equal(registry().modules["lib-a"].device, "pending");
    assert.equal(registry().modules["lib-b"].device.release, "1.0.0-rc.9");
  }));

for (const [name, edit, pattern] of [
  ["an archive the evidence does not name", { evidenceArchive: "e".repeat(64) }, /evidence names/],
  ["a build of another archive", { buildArchive: "e".repeat(64) }, /was built from archive/],
  ["a run on another device", { identity: { firmware: "15.1.0" } }, /not the release's/],
  ["a build of another screen", { screen: "dense" }, /not tour's adapters/],
  ["a journey without checks", { journey: { checks: undefined } }, /with "checks"/],
])
  test(`refuses ${name} and writes nothing`, () =>
    withFixture({ edit }, ({ root, registry, options }) => {
      assert.throws(
        () => writeDeviceRecord(root, options),
        (error) => error instanceof RokuUserError && pattern.test(error.message),
      );
      assert.equal(registry().modules["lib-a"].device, "pending");
    }));

test("refuses a run that did not report every check", () =>
  withFixture({ checks: { a: "PASS one" } }, ({ root, options }) =>
    assert.throws(() => writeDeviceRecord(root, options), /no result for tour's b/),
  ));

test("the registry check rejects a record that does not back the module", () =>
  withFixture({}, ({ root, registry, options }) => {
    const { path } = writeDeviceRecord(root, options);
    const check = (device, edit = (record) => record) => {
      const value = registry();
      value.modules["lib-a"].device = device;
      const record = JSON.parse(readFileSync(resolve(root, path), "utf8"));
      write(resolve(root, "compatibility/device-records/edited.json"), edit(record));
      return deviceRecordProblems(root, value, "lib-a").join("\n");
    };
    const edited = "compatibility/device-records/edited.json";
    assert.match(check("qualified"), /must be "pending" or/);
    assert.match(check({ release: "1.0.0-rc.9", record: "../registry.json" }), /must be in/);
    assert.match(
      check({ release: "1.0.0-rc.9", record: "compatibility/device-records/x.json" }),
      /cannot read/,
    );
    assert.match(check({ release: "1.0.0", record: path }), /records 1.0.0-rc.9, not 1.0.0/);
    assert.match(
      check({ release: "1.0.0-rc.9", record: edited }, (record) => ({
        ...record,
        modules: {},
      })),
      /does not record lib-a passing/,
    );
    assert.match(
      check({ release: "1.0.0-rc.9", record: edited }, (record) => ({
        ...record,
        journeys: [{ ...record.journeys[0], checks: { a: "FAIL edited" } }],
      })),
      /tour:a did not pass/,
    );
    assert.match(
      check({ release: "1.0.0-rc.9", record: edited }, (record) => ({
        ...record,
        failed: { "lib-a": ["tour:a FAIL"] },
      })),
      /records lib-a failing/,
    );
    assert.match(
      check({ release: "1.0.0-rc.9", record: edited }, (record) => ({
        ...record,
        modules: { "lib-a": ["tour:b"] },
      })),
      /tour:b does not cover lib-a/,
    );
  }));
