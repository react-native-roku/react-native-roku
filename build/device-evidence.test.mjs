import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { RokuUserError } from "./errors.mjs";
import { packageRoot } from "./index.mjs";
import {
  matchesClipping,
  deviceEvidenceAccepted,
  inspectRelease,
  readGitState,
} from "./release.mjs";
import { writeDeviceEvidence } from "../scripts/write-device-evidence.mjs";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const git = (root, ...args) => {
  const result = spawnSync(
    "git",
    ["-c", "user.name=Evidence test", "-c", "user.email=evidence@example.invalid", ...args],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};
const write = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === "string" ? value : JSON.stringify(value));
};
const device = { model: "4850X", firmware: "16.0.4" };

// Rounded and square frames that pass the clipping score (see clipping.test.mjs).
const gray = (n) => [n, n, n];
const bg = gray(32),
  art = [
    [240, 40, 0],
    [0, 40, 240],
  ],
  cell = [128, 144, 128];
function clippingFrame(role, state, sample) {
  const corners = role === "rounded" ? Array(4).fill(gray(46)) : [art[0], art[1], art[1], art[0]];
  return {
    role,
    state,
    sample,
    sha256: String((role === "square" ? 3 : 0) + state).repeat(64),
    patches: [
      bg,
      ...art,
      ...art,
      gray(255),
      state === 1 ? cell : bg,
      state === 1 ? bg : cell,
      gray([144, 88, 255][state]),
      gray(role === "rounded" ? 72 : 216),
    ],
    corners,
  };
}

/** A clean, tagged repository, a release-mode archive for HEAD and passing receipts. */
function release(edit = {}) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-evidence-"));
  const version = "1.0.0";
  write(resolve(root, "package.json"), { name: "react-native-roku", version, exports: {} });
  write(resolve(root, ".gitignore"), "release-evidence/\nwork/\n");
  git(root, "init", "-q");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "Fixture");
  git(root, "tag", `v${version}`);
  const head = git(root, "rev-parse", "HEAD");

  const packed = resolve(root, "work/package");
  write(resolve(packed, "package.json"), { name: "react-native-roku", version, exports: {} });
  write(resolve(packed, "compatibility/registry.json"), { modules: { "react-native": {} } });
  write(resolve(packed, "provenance.json"), {
    schema: "react-native-roku-provenance/v1",
    name: "react-native-roku",
    version,
    mode: "release",
    commit: edit.provenanceCommit ?? head,
    tag: `v${version}`,
    clean: true,
  });
  const archive = resolve(root, "work/react-native-roku.tgz");
  assert.equal(
    spawnSync("tar", ["-czf", archive, "-C", resolve(root, "work"), "package"]).status,
    0,
  );
  const archiveSha256 = sha(readFileSync(archive));

  const buildInputs = (name, zip, archiveHash = archiveSha256) => {
    write(resolve(root, "work", name, "inputs.json"), {
      archiveSha256: archiveHash,
      zipSha256: sha(zip),
      screen: "images",
    });
    return resolve(root, "work", name);
  };
  const smokeBuild = buildInputs("smoke-build", "smoke zip", edit.smokeArchive);
  const smoke = resolve(root, "work/smoke/report.json");
  write(smoke, {
    schema: "react-native-roku-device-smoke/v1",
    status: "passed",
    channel: { sha256: sha("smoke zip") },
    device: { ...device, modelName: "Ultra" },
    steps: [{ name: "launch", status: "passed" }],
    failures: [],
    restoration: { rollback: true },
    ...edit.smoke,
  });
  const journeyBuild = buildInputs("journey-build", "journey zip", edit.journeyArchive);
  const run = resolve(root, "work/journey-run");
  write(resolve(run, "identity.json"), {
    sha256: sha("journey zip"),
    rollbackSha256: sha("rollback"),
    ...device,
    ...edit.identity,
  });
  write(resolve(run, "restoration.json"), {
    sha256: sha("rollback"),
    installed: true,
    playbackClosed: true,
  });
  write(resolve(run, "journey/summary.json"), {
    sha256: sha("journey zip"),
    passed: true,
    ...edit.journey,
  });
  const group = ["rounded", "square"].flatMap((role) =>
    [0, 1, 2].flatMap((state) => [0, 1].map((sample) => clippingFrame(role, state, sample))),
  );
  const clipping = resolve(root, "work/clipping.json");
  write(clipping, {
    schema: "roku-preview-clipping/v1",
    archiveSha256: edit.clippingArchive ?? archiveSha256,
    fixtureSha256: "a".repeat(64),
    ...device,
    frames: group,
    ...edit.clipping,
  });
  return {
    root,
    head,
    archive,
    archiveSha256,
    options: {
      archive,
      smoke,
      smokeBuild,
      journeys: [`${journeyBuild},${run}`],
      clipping,
      now: () => new Date("2026-11-28T00:00:00Z"),
    },
  };
}

function refused(edit, pattern, change = () => {}) {
  const fixture = release(edit);
  try {
    change(fixture);
    assert.throws(
      () => writeDeviceEvidence(fixture.root, fixture.options),
      (error) => error instanceof RokuUserError && pattern.test(error.message),
    );
    assert.equal(
      spawnSync("test", ["-e", resolve(fixture.root, "release-evidence/device.json")]).status,
      1,
      "a refused run writes nothing",
    );
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
}

test("device evidence from passing receipts is accepted by the release check", () => {
  const fixture = release();
  try {
    const { path, evidence } = writeDeviceEvidence(fixture.root, fixture.options);
    assert.equal(path, resolve(fixture.root, "release-evidence/device.json"));
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), evidence);
    assert.equal(evidence.sourceCommit, fixture.head);
    assert.equal(evidence.artifactSha256, fixture.archiveSha256);
    assert.deepEqual(evidence.device, device);
    assert.equal(evidence.receipts.journeys.length, 1);
    assert.equal(deviceEvidenceAccepted(evidence, fixture.head), true);
    const receipt = JSON.parse(readFileSync(fixture.options.clipping, "utf8"));
    assert.equal(matchesClipping(evidence, receipt), true);
    for (const change of [
      { model: "other" },
      { firmware: "other" },
      { archiveSha256: "b".repeat(64) },
      { frames: receipt.frames.slice().reverse() },
    ])
      assert.equal(matchesClipping(evidence, { ...receipt, ...change }), false);
    for (const change of [
      { schema: "unknown" },
      { version: "0.1.0" },
      { device: null },
      { recordedAt: "invalid" },
      ...[{ smoke: null }, { journeys: [] }, { journeys: [{}] }, { clipping: null }].map(
        (update) => ({ receipts: { ...evidence.receipts, ...update } }),
      ),
    ])
      assert.equal(
        deviceEvidenceAccepted({ ...evidence, ...change }, fixture.head, evidence.version),
        false,
      );

    assert.equal(deviceEvidenceAccepted(evidence, "0".repeat(40)), false);
    assert.equal(
      deviceEvidenceAccepted({ ...evidence, deviceQualified: false }, fixture.head),
      false,
    );
    assert.equal(
      deviceEvidenceAccepted({ ...evidence, artifactSha256: "abc" }, fixture.head),
      false,
    );
    // The ignored file keeps the tree clean, and the release check reads it.
    assert.equal(readGitState(fixture.root).clean, true);
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("the release check lifts its device blocker only for the written evidence", () => {
  const fixture = release();
  try {
    const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json")));
    const { evidence } = writeDeviceEvidence(fixture.root, fixture.options);
    rmSync(resolve(fixture.root, "release-evidence/device.json"));
    // Use this repository's own policy and exports with a stable version.
    for (const path of ["compatibility", "config", "docs", "LICENSE"])
      spawnSync("cp", ["-R", resolve(packageRoot, path), resolve(fixture.root, path)]);
    write(resolve(fixture.root, "package.json"), {
      ...manifest,
      version: "1.0.0",
      publishConfig: { tag: "preview" },
    });
    write(resolve(fixture.root, "CHANGELOG.md"), "## [1.0.0]\n");
    const policy = JSON.parse(readFileSync(resolve(fixture.root, "config/release.json")));
    write(resolve(fixture.root, "config/release.json"), { ...policy, phase: "qualified" });
    const blocker = /device evidence/;
    const blockers = () =>
      inspectRelease(fixture.root, { git: { head: fixture.head, clean: true, tags: ["v1.0.0"] } })
        .blockers;
    assert.ok(blockers().some((value) => blocker.test(value)));
    write(resolve(fixture.root, "release-evidence/device.json"), {
      deviceQualified: true,
      sourceCommit: fixture.head,
      artifactSha256: fixture.archiveSha256,
    });
    assert.ok(blockers().some((value) => blocker.test(value)));
    write(resolve(fixture.root, "release-evidence/device.json"), evidence);
    assert.ok(!blockers().some((value) => blocker.test(value)));
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("device evidence refuses a dirty tree", () => {
  refused({}, /clean working tree.*notes\.txt/, ({ root }) =>
    write(resolve(root, "notes.txt"), "x"),
  );
});

test("device evidence refuses an archive that was not packed from HEAD", () => {
  refused({ provenanceCommit: "0".repeat(40) }, /release archive was rejected.*packed from/);
});

test("device evidence refuses receipts that name another archive", () => {
  refused({ clippingArchive: "c".repeat(64) }, /clipping receipt was rejected.*Archive mismatch/);
  refused({ journeyArchive: "c".repeat(64) }, /was built from archive c+/);
  refused({ smokeArchive: "c".repeat(64) }, /smoke ZIP was built from archive c+/);
});

test("device evidence refuses failed or incomplete receipts", () => {
  refused(
    { smoke: { status: "failed", failures: ["screenshot differs"] } },
    /smoke did not pass: screenshot differs/,
  );
  refused(
    { smoke: { channel: { sha256: sha("other zip") } } },
    /not the ZIP built from the archive/,
  );
  refused({ journey: { passed: false } }, /did not pass/);
  refused({ identity: { sha256: sha("other zip") } }, /not the ZIP built from the archive/);
  refused({}, /did not restore the device/, ({ root }) =>
    write(resolve(root, "work/journey-run/restoration.json"), { installed: false }),
  );
  refused({}, /no summary\.json or direction-score\.json/, ({ root }) =>
    rmSync(resolve(root, "work/journey-run/journey"), { recursive: true }),
  );
  refused({ clipping: { frames: [] } }, /clipping receipt was rejected/);
  refused({ identity: { firmware: "15.0.0" } }, /different devices/);
  refused({}, /Cannot read/, ({ options }) => {
    options.smoke = "/nonexistent/report.json";
  });
  refused({}, /at least one passed navigation journey/, ({ options }) => {
    options.journeys = [];
  });
});
