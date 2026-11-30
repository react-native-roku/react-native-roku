// Write compatibility/device-records/VERSION.json, which adapter modules passed
// their checks on a device with a released archive, and point those modules in
// compatibility/registry.json at it.
//
//   node scripts/write-device-record.mjs --evidence=DEVICE_EVIDENCE.json \
//     --archive=FILE --journey=JOURNEY_ID,BUILD_DIR,RUN_DIR [--journey=...]
//
// Run it after the release, from any later commit. Nothing here touches a device.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  coveredModules,
  deviceRecordDirectory,
  deviceRecordProblems,
  deviceRecordSchema,
} from "../build/deviceRecords.mjs";
import { RokuUserError } from "../build/errors.mjs";
import { packageRoot } from "../build/index.mjs";
import { checkJourney, deviceEvidenceSchema, readJson } from "./write-device-evidence.mjs";

const usage = `Usage: node scripts/write-device-record.mjs --evidence=FILE --archive=FILE --journey=ID,BUILD_DIR,RUN_DIR

  --evidence=FILE         the release's device evidence (pnpm release:device-evidence), which
                          names the release commit, archive and device
  --archive=FILE          the released archive; it must be the one the evidence names
  --journey=ID,BUILD,RUN  a registry device journey with "checks" (such as adapter-tour), the
                          benchmarks/consumers/prepare.mjs output built from the archive and
                          the benchmarks/navigation/lab.mjs output of its run (repeatable)

A module whose checks all passed points at the record; a module with a failed
check goes back to "pending".`;

const fail = (message) => {
  throw new RokuUserError(message);
};
const sameDevice = (a, b) => a.model === b.model && a.firmware === b.firmware;

/** Checks the receipts, writes the record and updates the registry. */
export function writeDeviceRecord(
  root,
  { evidence, archive, journeys = [], now = () => new Date() } = {},
) {
  if (!evidence) fail("Pass the release's device evidence with --evidence=FILE");
  if (!archive) fail("Pass the released archive with --archive=FILE");
  if (!journeys.length) fail("Pass at least one journey with --journey=ID,BUILD,RUN");
  const { value: release, sha256: evidenceSha256 } = readJson(
    resolve(evidence),
    "The device evidence",
  );
  if (
    release.schema !== deviceEvidenceSchema ||
    release.deviceQualified !== true ||
    !/^[a-f0-9]{40}$/.test(release.sourceCommit ?? "") ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(release.version ?? "")
  )
    fail(`${evidence} is not the device evidence of a release`);
  const archiveSha256 = createHash("sha256")
    .update(readFileSync(resolve(archive)))
    .digest("hex");
  if (archiveSha256 !== release.artifactSha256)
    fail(`The archive is ${archiveSha256}, but the evidence names ${release.artifactSha256}`);

  const registryPath = resolve(root, "compatibility/registry.json");
  const registry = JSON.parse(readFileSync(registryPath, "utf8"));
  const ran = journeys.map((spec) => {
    const [id, build, run, ...rest] = spec.split(",");
    if (!id || !build || !run || rest.length)
      fail(`Pass each --journey as ID,BUILD_DIR,RUN_DIR; got ${spec}`);
    const journey = registry.deviceJourneys?.[id];
    if (!journey?.checks) fail(`${id} is not a registry device journey with "checks"`);
    const checked = checkJourney(`${build},${run}`, archiveSha256, { requirePassed: false });
    if (checked.receipt.screen !== journey.screen)
      fail(`${run} ran the ${checked.receipt.screen} screen, not ${id}'s ${journey.screen}`);
    if (!sameDevice(checked.device, release.device))
      fail(
        `${run} ran on ${checked.device.model} ${checked.device.firmware}, not the release's ${release.device.model} ${release.device.firmware}`,
      );
    const results = checked.result.checks ?? {};
    for (const check of Object.keys(journey.checks))
      if (typeof results[check] !== "string") fail(`${run} has no result for ${id}'s ${check}`);
    return {
      id,
      ...checked.receipt,
      checks: Object.fromEntries(
        Object.keys(journey.checks).map((check) => [check, results[check]]),
      ),
    };
  });

  const modules = {},
    failed = {};
  for (const journey of ran)
    for (const [check, result] of Object.entries(journey.checks))
      for (const name of coveredModules(registry.deviceJourneys[journey.id], check)) {
        if (!registry.modules[name]) fail(`${journey.id} maps ${check} to unknown module ${name}`);
        const entry = `${journey.id}:${check}`;
        if (result.startsWith("PASS")) (modules[name] ??= []).push(entry);
        else (failed[name] ??= []).push(`${entry} ${result}`);
      }
  for (const name of Object.keys(failed)) delete modules[name];

  const path = `${deviceRecordDirectory}/${release.version}.json`;
  const record = {
    schema: deviceRecordSchema,
    version: release.version,
    sourceCommit: release.sourceCommit,
    artifactSha256: archiveSha256,
    releaseEvidenceSha256: evidenceSha256,
    device: release.device,
    journeys: ran,
    modules,
    failed,
    recordedAt: now().toISOString(),
  };
  mkdirSync(dirname(resolve(root, path)), { recursive: true });
  writeFileSync(resolve(root, path), JSON.stringify(record, null, 2) + "\n");

  const changed = [];
  for (const [name, module] of Object.entries(registry.modules)) {
    const before = JSON.stringify(module.device);
    if (modules[name]) module.device = { release: release.version, record: path };
    else if (failed[name] || module.device?.record === path) module.device = "pending";
    if (JSON.stringify(module.device) !== before) changed.push(name);
  }
  const problems = Object.keys(modules).flatMap((name) =>
    deviceRecordProblems(root, registry, name),
  );
  if (problems.length) fail(problems.join("\n"));
  writeFileSync(registryPath, JSON.stringify(registry, null, 2) + "\n");
  return { path, record, changed };
}

/** Formats the written files as the repository's Prettier check expects. */
async function format(root, files) {
  const prettier = await import("prettier");
  for (const file of files) {
    const path = resolve(root, file);
    const options = (await prettier.resolveConfig(path)) ?? {};
    writeFileSync(
      path,
      await prettier.format(readFileSync(path, "utf8"), { ...options, filepath: path }),
    );
  }
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      allowPositionals: false,
      options: {
        evidence: { type: "string" },
        archive: { type: "string" },
        journey: { type: "string", multiple: true },
        help: { type: "boolean" },
      },
    });
    if (values.help) console.log(usage);
    else {
      const { path, record, changed } = writeDeviceRecord(packageRoot, {
        evidence: values.evidence,
        archive: values.archive,
        journeys: values.journey,
      });
      await format(packageRoot, [path, "compatibility/registry.json"]);
      console.log(
        `Wrote ${path} for ${record.version} on ${record.device.model} firmware ${record.device.firmware}`,
      );
      console.log(`Passed: ${Object.keys(record.modules).join(", ") || "none"}`);
      for (const [name, why] of Object.entries(record.failed))
        console.log(`Failed: ${name} (${why.join("; ")})`);
      console.log(`Registry modules changed: ${changed.join(", ") || "none"}`);
    }
  } catch (error) {
    if (!(error instanceof RokuUserError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
