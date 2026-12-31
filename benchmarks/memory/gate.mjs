import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statfsSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { hermesProgram } from "./program.mjs";

const { values } = parseArgs({
  options: {
    hermes: { type: "string", default: process.env.ROKU_HERMES_EXECUTABLE },
    output: { type: "string" },
    baseline: { type: "string" },
    runtime: { type: "string", default: process.cwd() },
    "tv-input-demo": { type: "string" },
  },
});
assert.ok(values.hermes && values.output, "Usage: pnpm perf:memory --hermes PATH --output NEW_DIR");
const vm = resolve(values.hermes);
const runtime = resolve(values.runtime);
const out = resolve(values.output);
const cycles = 10;
const limitBytes = 2 * 1024 * 1024;
const engine = "direct";
const baseline = values.baseline && JSON.parse(readFileSync(resolve(values.baseline), "utf8"));
if (baseline) assert.equal(baseline.status, "pass", "Use a passing memory report as the baseline");

const git = (...args) => execFileSync("git", ["-C", runtime, ...args], { encoding: "utf8" }).trim();
assert.equal(git("status", "--porcelain"), "", "The runtime worktree must be clean");
const { bavail, bsize } = statfsSync(runtime);
assert.ok(bavail * bsize >= 28 * 1024 ** 3, "The memory build needs 28 GiB free");
const revision = git("rev-parse", "HEAD");
const fromRuntime = (file) => import(pathToFileURL(join(runtime, file)));
const { defaultAppsRoot, installApp, loadApps, overlayRnr, paths } =
  await fromRuntime("scripts/north-star.mjs");
const app = loadApps().find(({ id }) => id === "tv-input-demo");
assert.ok(app, "The runtime must register TVInputDemo");
const appSource = resolve(values["tv-input-demo"] ?? join(defaultAppsRoot(runtime), app.id));
assert.ok(existsSync(appSource), "Pass --tv-input-demo with the path to a local TVInputDemo clone");
execFileSync("git", ["-C", appSource, "cat-file", "-e", app.commit + "^{commit}"]);
mkdirSync(out);

function run(program, args, log, cwd, env = process.env) {
  const fd = openSync(log, "w");
  try {
    const result = spawnSync(program, args, { cwd, env, stdio: ["ignore", fd, fd] });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, `Run failed (${result.signal ?? result.status}). See ${log}`);
  } finally {
    closeSync(fd);
  }
}

function buildArchives(project, cli, output) {
  const archives = {};

  const env = {
    ...process.env,
    RNR_ENGINE: engine,
    RNR_EXPERIMENTS: "",
  };
  for (const key of [
    "RNR_PERF_TRACE",
    "RNR_STARTUP_TRACE",
    "RNR_DISABLE_MASK_REPAINT",
    "RNR_TEXT_RASTER_CACHE_MIB",
  ])
    delete env[key];
  run(process.execPath, [cli, "build"], join(output, engine + "-build.log"), project, env);
  const graph = JSON.parse(
    readFileSync(join(project, ".roku/src/generated/frontend.metafile.json"), "utf8"),
  );
  const directFrontend = Object.keys(graph.inputs).some((name) =>
    /src\/direct\/index\.ts$/.test(name),
  );
  assert.equal(directFrontend, true, "Packed frontend engine");
  const zip = join(output, engine + ".zip");
  cpSync(join(project, "dist/roku-app.zip"), zip);
  archives[engine] = createHash("sha256").update(readFileSync(zip)).digest("hex");
  const source = execFileSync("unzip", ["-p", zip, "source/compiled/index.js"], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  writeFileSync(join(output, engine + "-sdk-original.js"), source);
  return archives;
}

function buildReference() {
  const stage = join(runtime, ".local", "tv-reference-soak-memory-" + randomUUID());
  mkdirSync(join(runtime, ".local"), { recursive: true });
  try {
    run(
      process.execPath,
      [join(runtime, "examples/tv-reference/tools/stage-soak.mjs"), stage],
      join(out, "stage.log"),
      runtime,
    );
    mkdirSync(join(stage, "node_modules"));
    symlinkSync(runtime, join(stage, "node_modules/react-native-roku"), "dir");
    cpSync(join(stage, "journeys.json"), join(out, "journeys.json"));
    return buildArchives(stage, join(runtime, "bin/react-native-roku.mjs"), out);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

async function buildDialog(output) {
  mkdirSync(output);
  const stage = join(output, "stage");
  mkdirSync(stage);
  try {
    const { checkout, appDirectory } = paths(app, stage);
    const source = join(stage, "source.tar");
    mkdirSync(checkout);
    execFileSync("git", ["-C", appSource, "archive", "--output", source, app.commit]);
    run("tar", ["-xf", source], join(output, "source.log"), checkout);
    installApp(app, stage, 28);

    const pack = join(output, "runtime.tgz");
    const release = join(runtime, "scripts/release.mjs");
    const packEnv = {
      ...process.env,
      RNR_PACK_MODE: "snapshot",
      npm_config_ignore_scripts: "true",
      pnpm_config_ignore_scripts: "true",
    };
    assert.ok(
      !existsSync(join(runtime, "provenance.json")),
      "Finish the existing runtime pack first",
    );
    try {
      run(process.execPath, [release, "--prepack"], join(output, "prepack.log"), runtime, packEnv);
      run("pnpm", ["pack", "--out", pack], join(output, "pack.log"), runtime, packEnv);
    } finally {
      run(
        process.execPath,
        [release, "--postpack"],
        join(output, "postpack.log"),
        runtime,
        packEnv,
      );
    }
    const { verifyArchive } = await fromRuntime("build/release.mjs");
    const packed = verifyArchive(pack, { commit: revision, mode: "snapshot" });
    overlayRnr(app, stage, pack);
    cpSync(
      join(runtime, "compatibility/north-star", app.id, "journeys.json"),
      join(output, "journeys.json"),
    );
    return {
      sourceCommit: app.commit,
      runtimeArchiveSha256: packed.sha256,
      archives: buildArchives(
        appDirectory,
        join(appDirectory, "node_modules/react-native-roku/bin/react-native-roku.mjs"),
        output,
      ),
    };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

const reference = { output: out, screen: "home", cycles: [5, 10] };
const dialog = {
  output: join(out, "tv-input-demo"),
  screen: "returned",
  cycles: [1, 5, 10],
  replay: readFileSync(new URL("dialog-replay.js", import.meta.url), "utf8"),
};

async function measure(workload, height, census = false) {
  const directory = join(workload.output, `${engine}${census ? "-census" : ""}-${height}`);
  mkdirSync(directory);
  const log = join(directory, "arm.log");
  const program = join(directory, "program.js");
  const archive = readFileSync(join(workload.output, engine + "-sdk-original.js"), "utf8");
  const journeys = JSON.parse(readFileSync(join(workload.output, "journeys.json"), "utf8"));
  writeFileSync(
    program,
    await hermesProgram({
      runtime,
      archive,
      journeys,
      engine,
      height,
      cycles,
      census,
      replay: workload.replay,
    }),
  );
  run(
    vm,
    ["-O0", "-exec", "-w", "-bs", "-Xes6-promise", "-Xmicrotask-queue", "-lazy", program],
    log,
    runtime,
  );
  const rows = readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line.startsWith("P7 "))
    .map((line) => JSON.parse(line.slice(3)));
  const [info, ...extraInfo] = rows.filter((row) => row.kind === "runtime");
  const [complete, ...extraCompletions] = rows.filter((row) => row.kind === "complete");
  assert.equal(extraInfo.length + extraCompletions.length, 0, log);
  assert.equal(info?.properties["Bytecode Version"], 96, "Pass a Hermes HBC 96 CLI");
  assert.deepEqual(complete, { kind: "complete", engine, height, cycles, pendingTimers: 0 }, log);
  assert.deepEqual(
    rows.filter((row) => row.kind === "cycle").map((row) => row.cycle),
    Array.from({ length: cycles }, (_, index) => index + 1),
    log,
  );
  const checkpoints = rows.filter((row) => row.kind === "checkpoint");
  assert.equal(
    checkpoints.find((row) => row.screen === "teardown")?.native.activeNativeNodes,
    1,
    log,
  );
  const settled = checkpoints.filter((row) => row.screen === workload.screen);
  assert.deepEqual(
    settled.map((row) => row.cycle),
    workload.cycles,
    log,
  );
  return settled;
}

async function compare(workload, height) {
  const history =
    workload === reference ? baseline?.checkpoints : baseline?.tvInputDemo?.checkpoints;
  const direct = await measure(workload, height);
  const census = await measure(workload, height, true);
  return census.map((settled, index) => {
    const { registered, liveRetired, liveReattached } = settled.retired;
    assert.ok(
      Number.isInteger(registered) && registered > 0,
      "The retirement census must be populated",
    );
    assert.ok(Number.isInteger(liveRetired) && liveRetired >= 0 && liveRetired <= registered);
    const baselineBytes = baseline
      ? history?.find((point) => point.height === height && point.cycle === settled.cycle)
          ?.directBytes
      : direct[0].stats.js_allocatedBytes;
    const directBytes = direct[index].stats.js_allocatedBytes;
    assert.ok(
      Number.isFinite(baselineBytes) && Number.isFinite(directBytes),
      "Missing matched heap checkpoint",
    );
    const deltaBytes = directBytes - baselineBytes;
    return {
      height,
      cycle: settled.cycle,
      baselineBytes,
      directBytes,
      deltaBytes,
      registered,
      liveRetired,
      liveReattached,
      heapPass: deltaBytes <= limitBytes,
      retirementPass: liveRetired === 0,
    };
  });
}
const archives = buildReference();
const checkpoints = [];
for (const height of [720, 1080]) checkpoints.push(...(await compare(reference, height)));
const tvInputDemo = { ...(await buildDialog(dialog.output)), checkpoints: [] };
for (const height of [720, 1080]) tvInputDemo.checkpoints.push(...(await compare(dialog, height)));
const passed = [...checkpoints, ...tvInputDemo.checkpoints].every(
  (point) => point.heapPass && point.retirementPass,
);
const report = JSON.stringify(
  {
    runtime: revision,
    baseline: baseline ? baseline.runtime : "first-settled-cycle",
    archives,
    limitBytes,
    status: passed ? "pass" : "fail",
    checkpoints,
    tvInputDemo,
  },
  null,
  2,
);
writeFileSync(join(out, "gate.json"), report + "\n");
console.log(report);
process.exitCode = passed ? 0 : 1;
