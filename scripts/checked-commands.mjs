import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { packageRoot } from "../build/index.mjs";
import { prepareQualificationRun } from "./qualificationRun.mjs";
import { qualifyPackage, verifyPackedQualification } from "./qualify-package.mjs";

const group = process.argv[2];
if (!["fast", "tests", "migration", "coverage", "full"].includes(group))
  throw Error("Choose fast, tests, migration, coverage or full checks");
const archiveArg = process.argv.find((arg) => arg.startsWith("--archive="))?.slice(10);
const outputArg = process.argv.find((arg) => arg.startsWith("--output="))?.slice(9);
function run(program, args, env = process.env) {
  const result = spawnSync(program, args, { cwd: packageRoot, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const reason = result.signal ? `signal ${result.signal}` : `exit ${result.status}`;
    console.error(`Check stopped in ${group}: ${program} ${args.join(" ")} (${reason})`);
    process.exit(result.status ?? 1);
  }
}
function measureCoverage() {
  const directory = mkdtempSync(resolve(tmpdir(), "rnr-coverage-"));
  process.on("exit", () => rmSync(directory, { recursive: true, force: true }));
  const blobs = resolve(directory, "blobs"),
    vitest = resolve(packageRoot, "node_modules/vitest/vitest.mjs");
  const env = { ...process.env };
  delete env.RNR_COVERAGE_PART;
  run(
    process.execPath,
    [
      vitest,
      "run",
      "--coverage",
      "--reporter=blob",
      "--outputFile=" + resolve(blobs, "planned.json"),
    ],
    {
      ...env,
      RNR_TEST_ENGINE: "planned",
      RNR_COVERAGE_PART: resolve(directory, "planned"),
    },
  );
  run(process.execPath, ["scripts/check-direct-tests.mjs", "--coverage=" + directory], env);
  run(process.execPath, [vitest, "run", "--merge-reports=" + blobs, "--coverage"], env);
}
if (group === "tests") {
  delete process.env.RNR_LEGACY_FIXTURES;
  if ((process.env.RNR_TEST_ENGINE ?? "direct") === "direct") {
    run(process.execPath, ["--test", "scripts/direct-test-routing.test.mjs"]);
    run(process.execPath, ["scripts/check-direct-tests.mjs"]);
  } else {
    run(process.execPath, [resolve(packageRoot, "node_modules/vitest/vitest.mjs"), "run"]);
  }
  run(process.execPath, [
    "--test",
    "--test-skip-pattern=^migration: ",
    ...readdirSync(resolve(packageRoot, "build"))
      .filter((name) => name.endsWith(".test.mjs"))
      .sort()
      .map((name) => "build/" + name),
    "build/testing/node.test.mjs",
    "scripts/library-health.test.mjs",
    "scripts/library-scan.test.mjs",
    "scripts/renderProcess.test.mjs",
    "scripts/north-star.test.mjs",
    "scripts/north-star-metric.test.mjs",
    "scripts/hostJourney.test.mjs",
    "scripts/timedRaster.test.mjs",
    "benchmarks/consumers/settingsRaster.test.mjs",
    "benchmarks/media/check-expo.test.mjs",
    "benchmarks/media/check-tracks.test.mjs",
    "scripts/perf-counters.test.mjs",
  ]);
} else if (group === "migration") {
  const files = readdirSync(resolve(packageRoot, "build")).filter(
    (file) =>
      file.endsWith(".test.mjs") &&
      readFileSync(resolve(packageRoot, "build", file), "utf8").includes("migration: "),
  );
  if (!files.length) throw Error("No migration tests registered");
  run(
    process.execPath,
    ["--test", "--test-name-pattern=^migration: ", ...files.map((file) => "build/" + file)],
    { ...process.env, RNR_LEGACY_FIXTURES: "1" },
  );
  run("pnpm", ["perf:counters", "--engine=planned"], { ...process.env, RNR_LEGACY_FIXTURES: "1" });
  run("pnpm", ["perf:counters", "gate-direct"], { ...process.env, RNR_LEGACY_FIXTURES: "1" });
} else if (group === "coverage") {
  measureCoverage();
} else if (group === "fast") {
  run("pnpm", ["format:check"]);
  for (const script of [
    "typecheck",
    "test",
    "test:migration",
    "check:package",
    "check:compatibility",
    "check:rn-surface",
    "check:compat-readme",
    "check:independence",
    "test:navigation",
  ])
    run("pnpm", [script]);
} else {
  if (archiveArg !== undefined && existsSync(archiveArg))
    throw Error("Choose a fresh package-check archive; existing evidence is preserved");
  prepareQualificationRun({ projectRoot: packageRoot, label: "package-check" });
  let directory;
  if (archiveArg === undefined || outputArg === undefined) {
    const parent = resolve(packageRoot, ".local");
    mkdirSync(parent, { recursive: true });
    directory = resolve(parent, "package-check-" + randomUUID());
    mkdirSync(directory);
    console.error(`Package check directory: ${directory}`);
    process.on("exit", (code) => {
      if (code === 0 && !process.argv.includes("--keep")) rmSync(directory, { recursive: true });
      else console.error(`Package check kept at ${directory}`);
    });
  }
  const archive = archiveArg ?? resolve(directory, "runtime.tgz");
  const output = outputArg ?? resolve(directory, "evidence");
  run("pnpm", ["check:fast"]);
  mkdirSync(dirname(resolve(archive)), { recursive: true });
  run("pnpm", ["pack", "--out", archive]);
  const result = qualifyPackage(["--archive=" + archive, "--output=" + output]);
  verifyPackedQualification({ archive, output, manifestSha256: result.manifestSha256 });
  console.log(JSON.stringify(result));
}
