// Write release-evidence/device.json, the device evidence a stable (1.0 or
// later) release needs, from the receipts of the device checks that were run on
// the exact release archive.
//
//   node scripts/write-device-evidence.mjs --archive=FILE \
//     --smoke=SMOKE_DIR/report.json --smoke-build=BUILD_DIR \
//     --journey=BUILD_DIR,DEVICE_RUN_DIR [--journey=...] \
//     --clipping=clipping-receipt.json
//
// Run with --help for what each receipt is. Nothing here touches a device.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { verifyReceipt } from "../benchmarks/clipping/verify.mjs";
import { RokuUserError } from "../build/errors.mjs";
import { packageRoot } from "../build/index.mjs";
import { deviceEvidencePath, readGitState, verifyArchive } from "../build/release.mjs";

export const deviceEvidenceSchema = "react-native-roku-device-evidence/v1";

const usage = `Usage: node scripts/write-device-evidence.mjs --archive=FILE --smoke=FILE --smoke-build=DIR --journey=BUILD_DIR,RUN_DIR --clipping=FILE

  --archive=FILE         the release archive made by pnpm release:pack
  --smoke=FILE           report.json written by scripts/device-smoke.mjs
  --smoke-build=DIR      the benchmarks/consumers/prepare.mjs output whose fixture.zip was
                         smoke tested; it ties the smoke ZIP to the archive
  --journey=BUILD,RUN    a passed navigation journey: the prepare.mjs output directory and
                         the benchmarks/navigation/lab.mjs output directory (repeat for each
                         journey; images, settings, settings-storage, catalog and deep-*)
  --clipping=FILE        the compact receipt printed by benchmarks/clipping/verify.mjs
  --output=FILE          where to write (default ${deviceEvidencePath}, which git ignores)

Run it from a clean checkout of the tagged release commit.`;

const hex = /^[a-f0-9]{64}$/;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fail = (message) => {
  throw new RokuUserError(message);
};

export function readJson(path, what) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return fail(`Cannot read ${what} at ${path}`);
  }
  try {
    return { value: JSON.parse(text), sha256: digest(text) };
  } catch {
    return fail(`${what} at ${path} is not valid JSON`);
  }
}

const text = (value) => typeof value === "string" && value.trim().length > 0;

function identityOf(what, { model, firmware }) {
  if (!text(model) || !text(firmware))
    fail(`${what} does not record the device model and firmware`);
  return { model, firmware };
}

/** A prepare.mjs output directory: its inputs must name this archive. */
function readBuild(directory, what, archiveSha256) {
  const { value: inputs } = readJson(resolve(directory, "inputs.json"), `${what} build inputs`);
  if (inputs.archiveSha256 !== archiveSha256)
    fail(`${what} was built from archive ${inputs.archiveSha256}, not ${archiveSha256}`);
  if (!hex.test(inputs.zipSha256 ?? "")) fail(`${what} build inputs do not record the ZIP hash`);
  return inputs;
}

function checkSmoke(file, buildDirectory, archiveSha256) {
  if (!file) fail("Pass the device smoke report with --smoke=FILE");
  if (!buildDirectory)
    fail(
      "Pass --smoke-build=DIR; the smoke report records only its ZIP, so the build directory ties it to the archive",
    );
  const { value: report, sha256 } = readJson(resolve(file), "The device smoke report");
  if (report.schema !== "react-native-roku-device-smoke/v1")
    fail(`${file} is not a device smoke report`);
  const failed = report.steps?.find((step) => step.status !== "passed");
  if (report.status !== "passed" || report.failures?.length || failed)
    fail(`The device smoke did not pass${report.failures?.[0] ? `: ${report.failures[0]}` : ""}`);
  // device-smoke records { rollback, foreground, ... } once it has verified the restore and
  // { verified: false, error } when it could not; an older or edited report may have neither.
  const restored = report.restoration;
  if (
    !restored ||
    restored.verified === false ||
    (restored.rollback !== true && !restored.foreground)
  )
    fail("The device smoke report does not show the device restored");
  const inputs = readBuild(buildDirectory, "The smoke ZIP", archiveSha256);
  if (report.channel?.sha256 !== inputs.zipSha256)
    fail(`The device smoke ran ${report.channel?.sha256}, not the ZIP built from the archive`);
  return {
    receipt: { receiptSha256: sha256, zipSha256: inputs.zipSha256 },
    device: identityOf("The device smoke report", report.device ?? {}),
  };
}

/**
 * A journey run on a build of the archive that restored the device. It must
 * have passed unless `requirePassed` is false (a device record keeps the
 * results of each check, including failed ones).
 */
export function checkJourney(spec, archiveSha256, { requirePassed = true } = {}) {
  const [buildDirectory, runDirectory, ...rest] = spec.split(",");
  if (!buildDirectory || !runDirectory || rest.length)
    fail(`Pass each --journey as BUILD_DIR,RUN_DIR; got ${spec}`);
  const what = `The journey in ${runDirectory}`;
  const inputs = readBuild(buildDirectory, what, archiveSha256);
  const run = (name) => readJson(resolve(runDirectory, name), `${what} ${name}`);
  const { value: identity } = run("identity.json");
  if (identity.sha256 !== inputs.zipSha256)
    fail(`${what} ran ${identity.sha256}, not the ZIP built from the archive`);
  const { value: restoration } = run("restoration.json");
  if (
    restoration.installed !== true ||
    restoration.playbackClosed !== true ||
    !hex.test(identity.rollbackSha256 ?? "") ||
    restoration.sha256 !== identity.rollbackSha256
  )
    fail(`${what} did not restore the device`);
  // Replay journeys write summary.json; deep routes write direction-score.json.
  // A trace-only result (warm, holdout) has no pass/fail verdict and cannot count.
  const journey = resolve(runDirectory, "journey");
  let verdict;
  for (const name of ["summary.json", "direction-score.json"]) {
    try {
      verdict = { name, ...readJson(resolve(journey, name), `${what} ${name}`) };
      break;
    } catch {}
  }
  if (!verdict) fail(`${what} has no summary.json or direction-score.json to show it passed`);
  const { value } = verdict;
  const passed =
    verdict.name === "direction-score.json"
      ? value.status === "PASS"
      : value.passed === true ||
        (Number.isInteger(value.rounds) &&
          value.rounds > 0 &&
          value.completedRounds === value.rounds);
  if (!passed && requirePassed) fail(`${what} did not pass`);
  return {
    receipt: {
      screen: inputs.screen ?? null,
      result: verdict.name,
      resultSha256: verdict.sha256,
      zipSha256: inputs.zipSha256,
    },
    device: identityOf(`${what} identity.json`, identity),
    passed,
    result: value,
  };
}

function checkClipping(file, archiveSha256) {
  if (!file) fail("Pass the physical clipping receipt with --clipping=FILE");
  const { value: receipt, sha256 } = readJson(resolve(file), "The clipping receipt");
  try {
    verifyReceipt(receipt, archiveSha256);
  } catch (error) {
    fail(`The clipping receipt was rejected: ${error.message.split("\n")[0]}`);
  }
  return {
    receipt: {
      receiptSha256: sha256,
      measurementsSha256: digest(JSON.stringify(receipt)),
      fixtureSha256: receipt.fixtureSha256,
      frames: receipt.frames.length,
    },
    device: identityOf("The clipping receipt", receipt),
  };
}

/**
 * Check every receipt against the release archive and write the device evidence.
 * Refuses a dirty tree, an archive that was not packed from HEAD in release
 * mode, a failed receipt, or receipts from different devices.
 */
export function writeDeviceEvidence(
  root,
  { archive, smoke, smokeBuild, journeys = [], clipping, output, now = () => new Date() } = {},
) {
  if (!archive) fail("Pass the release archive with --archive=FILE");
  if (!journeys.length)
    fail("Pass at least one passed navigation journey with --journey=BUILD,RUN");
  const git = readGitState(root);
  if (!git.head) fail("Device evidence needs a source commit");
  if (!git.clean)
    fail(
      `Device evidence needs a clean working tree; commit or remove: ${git.changes
        .slice(0, 5)
        .map((line) => line.trim())
        .join(", ")}`,
    );
  const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  let verified;
  try {
    verified = verifyArchive(resolve(archive), { commit: git.head, mode: "release", version });
  } catch (error) {
    fail(`The release archive was rejected: ${error.message.split("\n").join("; ")}`);
  }
  const artifactSha256 = verified.sha256;
  const checks = {
    smoke: checkSmoke(smoke, smokeBuild, artifactSha256),
    journeys: journeys.map((spec) => checkJourney(spec, artifactSha256)),
    clipping: checkClipping(clipping, artifactSha256),
  };
  const [device, ...others] = [
    checks.smoke.device,
    ...checks.journeys.map((check) => check.device),
    checks.clipping.device,
  ];
  for (const other of others)
    if (other.model !== device.model || other.firmware !== device.firmware)
      fail(
        `The receipts come from different devices: ${device.model} ${device.firmware} and ${other.model} ${other.firmware}`,
      );
  const evidence = {
    schema: deviceEvidenceSchema,
    deviceQualified: true,
    sourceCommit: git.head,
    artifactSha256,
    version,
    device,
    receipts: {
      smoke: checks.smoke.receipt,
      journeys: checks.journeys.map((check) => check.receipt),
      clipping: checks.clipping.receipt,
    },
    recordedAt: now().toISOString(),
  };
  const path = resolve(root, output ?? deviceEvidencePath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(evidence, null, 2) + "\n");
  return { path, evidence };
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      allowPositionals: false,
      options: {
        archive: { type: "string" },
        smoke: { type: "string" },
        "smoke-build": { type: "string" },
        journey: { type: "string", multiple: true },
        clipping: { type: "string" },
        output: { type: "string" },
        help: { type: "boolean" },
      },
    });
    if (values.help) console.log(usage);
    else {
      const { path, evidence } = writeDeviceEvidence(packageRoot, {
        archive: values.archive,
        smoke: values.smoke,
        smokeBuild: values["smoke-build"],
        journeys: values.journey,
        clipping: values.clipping,
        output: values.output,
      });
      console.log(
        `Wrote ${path}\nCommit ${evidence.sourceCommit}, archive ${evidence.artifactSha256}, ${evidence.device.model} firmware ${evidence.device.firmware}`,
      );
    }
  } catch (error) {
    if (error instanceof RokuUserError || error.code?.startsWith("ERR_PARSE_ARGS")) {
      console.error(`Error: ${error.message}`);
      if (!(error instanceof RokuUserError) || error.usage) console.error(`\n${usage}`);
    } else console.error(error?.stack ?? String(error));
    process.exitCode = 1;
  }
}
