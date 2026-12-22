import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { packageRoot } from "./index.mjs";
const sdkRequire = createRequire(
  resolve(packageRoot, "node_modules/@roku-sdk/tooling/package.json"),
);
const yaml = sdkRequire("js-yaml");
const read = (path) => yaml.load(readFileSync(resolve(packageRoot, path), "utf8"));
const runs = (job, text) => job.steps.some((step) => step.run?.includes(text));
const uses = (job, action) => job.steps.some((step) => step.uses?.startsWith(action + "@"));

test("CI runs the fast checks and coverage on both release branches and pull requests", () => {
  const ci = read(".github/workflows/ci.yml");
  assert.deepEqual(ci.on.push.branches, ["main", "standalone-main"]);
  assert.ok("pull_request" in ci.on);
  const { fast } = ci.jobs;
  assert.equal(fast["runs-on"], "ubuntu-latest");
  assert.equal(fast["timeout-minutes"], 20);
  const checkout = fast.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  assert.equal(checkout.with["fetch-depth"], 0);
  assert.ok(runs(fast, "pnpm check:fast"));
  assert.ok(runs(fast, "pnpm test:coverage"));
  assert.ok(
    fast.steps.some(
      (step) => step.uses?.startsWith("actions/upload-artifact@") && step.with.path === "coverage/",
    ),
  );
  assert.ok(!runs(fast, "sudo rm -rf"), "Hosted runners have enough disk for the fast lane");
});

test("nightly runs every lane on both hosts plus the performance trend and parity", () => {
  const { full, performance, parity } = read(".github/workflows/nightly.yml").jobs;
  assert.deepEqual(full.strategy.matrix.os, ["ubuntu-latest", "macos-latest"]);
  assert.ok(uses(full, "browser-actions/setup-chrome"));
  assert.ok(runs(full, 'pnpm check --archive="$PWD/.local/ci-qualification/runtime.tgz"'));
  const kept = full.steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(kept.if, "failure()");
  assert.match(kept.with.path, /\.local\/ci-qualification\//);
  assert.match(kept.with.path, /scratch/);
  assert.ok(runs(performance, "node scripts/host-performance.mjs"));
  assert.ok(runs(performance, "--base-archive="));
  assert.ok(uses(parity, "browser-actions/setup-chrome"));
  assert.ok(runs(parity, "node scripts/qualify-core-ui.mjs"));
});

test("device smoke runs only on the lab runner with the device secrets", () => {
  const workflow = read(".github/workflows/device-smoke.yml");
  const { smoke } = workflow.jobs;
  assert.deepEqual(smoke["runs-on"], ["self-hosted", "roku-lab"]);
  assert.deepEqual(Object.keys(workflow.on), ["workflow_dispatch"]);
  assert.equal(smoke.environment, "roku-lab");
  assert.match(
    smoke.if,
    /github.event.repository.private && github.ref == 'refs\/heads\/main' && github.ref_protected/,
  );
  assert.equal(workflow.concurrency["cancel-in-progress"], false);
  const device = smoke.steps.find((step) => step.run?.includes("scripts/device-smoke.mjs"));
  assert.equal(device.env.ROKU_HOST, "${{ secrets.ROKU_HOST }}");
  assert.equal(device.env.ROKU_DEV_PASSWORD, "${{ secrets.ROKU_DEV_PASSWORD }}");
  assert.ok(runs(smoke, 'react-native-roku.mjs" init'));
});

test("release workflow defaults to preparation", () => {
  const release = read(".github/workflows/release.yml");
  const { prepare, stage } = release.jobs;
  assert.equal(release.on.workflow_dispatch.inputs["preparation-run"].required, false);
  assert.equal(prepare.if, "inputs.preparation-run == ''");
  assert.equal(stage.if, "inputs.preparation-run != '' && startsWith(github.ref, 'refs/tags/v')");
  assert.equal(stage.environment, "npm-release");
  assert.ok(runs(stage, 'git verify-tag "$GITHUB_REF"'));
  assert.ok(runs(stage, 'git verify-commit "$GITHUB_SHA"'));
  assert.equal(stage.permissions["id-token"], "write");
  assert.deepEqual(prepare.permissions, { contents: "read", actions: "read" });
  // Each attempt uploads its own artifact, and the rehearsal downloads exactly
  // that upload by its immutable ID and digest.
  const upload = prepare.steps.find((step) => step.id === "upload");
  assert.equal(upload.with.name, "release-candidate-${{ github.run_attempt }}");
  assert.ok(!uses(prepare, "actions/download-artifact"));
  const transfer = prepare.steps.find((step) => step.env?.ARTIFACT_ID);
  assert.equal(transfer.env.ARTIFACT_ID, "${{ steps.upload.outputs.artifact-id }}");
  assert.equal(transfer.env.ARTIFACT_SHA256, "${{ steps.upload.outputs.artifact-digest }}");
  assert.match(transfer.run, /actions\/artifacts\/\$ARTIFACT_ID\/zip/);
  assert.match(transfer.run, /sha256sum --check/);
  const diagnostics = prepare.steps.find(
    (step) => step.name === "Show failed package lane diagnostics",
  );
  assert.equal(diagnostics.if, "failure()");
  assert.ok(stage.steps.some((step) => step.run?.includes("node scripts/release.mjs --check ")));
  // Tags publish release-mode archives; other refs can only prepare snapshots.
  const seal = prepare.steps.find((step) => step.id === "seal").run;
  assert.match(
    seal,
    /if \[\[ "\$GITHUB_REF_TYPE" == tag \]\]; then mode=release; else mode=snapshot; fi/,
  );
  assert.match(seal, /RNR_PACK_MODE="\$mode" pnpm check --archive=/);
  assert.match(seal, /--verify-archive="\$candidate\/react-native-roku\.tgz" --mode="\$mode"/);
  assert.ok(
    stage.steps.some((step) =>
      step.run?.includes(
        'node scripts/release.mjs --verify-archive="$candidate/react-native-roku.tgz" --mode=release',
      ),
    ),
  );
  assert.ok(
    stage.steps.some(
      (step) =>
        step.uses?.startsWith("actions/download-artifact@") &&
        step.with["run-id"] === "${{ inputs.preparation-run }}" &&
        step.with.name === "release-candidate-${{ steps.reviewed.outputs.attempt }}",
    ),
  );
  const reviewed = stage.steps.find((step) => step.id === "reviewed");
  assert.match(reviewed.run, /echo "attempt=\$attempt" >> "\$GITHUB_OUTPUT"/);
  const publish = stage.steps.at(-1);
  const command = publish.run;
  assert.match(command, /^npm stage publish \.local\/candidate\/react-native-roku\.tgz /m);
  assert.match(command, /--tag "\$DIST_TAG"/);
  assert.equal(publish.env.DIST_TAG, "${{ steps.readiness.outputs.dist-tag }}");
  assert.match(command, /--provenance/);
  assert.ok(stage.steps.every((step) => !/\b(?:npm|pnpm) pack\b/.test(step.run ?? "")));
});

test("workflow actions use immutable revisions", () => {
  for (const name of ["ci", "nightly", "device-smoke", "release", "upstream-watch"])
    for (const job of Object.values(read(".github/workflows/" + name + ".yml").jobs))
      for (const step of job.steps) if (step.uses) assert.match(step.uses, /@[0-9a-f]{40}$/);
});

test("staging verifies the owner's evidence signature and the matching physical measurements", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /gpg --batch --verify .*device\.asc.*release-evidence\/device\.json/);
  assert.match(workflow, /evidence\.artifactSha256 !== process\.env\.EXPECTED_ARCHIVE/);
  assert.match(workflow, /!matchesClipping\(evidence,/);
});
