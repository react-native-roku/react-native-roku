import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  cpSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statfsSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { hermesProgram } from "./program.mjs";

const { values } = parseArgs({
  options: {
    hermes: { type: "string", default: process.env.ROKU_HERMES_EXECUTABLE },
    output: { type: "string" },
    runtime: { type: "string", default: process.cwd() },
  },
});
assert.ok(values.hermes && values.output, "Usage: pnpm perf:memory --hermes PATH --output NEW_DIR");
const vm = resolve(values.hermes);
const runtime = resolve(values.runtime);
const out = resolve(values.output);
const cycles = 10;
const limitBytes = 2 * 1024 * 1024;
const engines = ["planned", "direct"];

const git = (...args) => execFileSync("git", ["-C", runtime, ...args], { encoding: "utf8" }).trim();
assert.equal(git("status", "--porcelain"), "", "The runtime worktree must be clean");
const { bavail, bsize } = statfsSync(runtime);
assert.ok(bavail * bsize >= 28 * 1024 ** 3, "The memory build needs 28 GiB free");
const revision = git("rev-parse", "HEAD");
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

const archives = {};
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
  for (const engine of engines) {
    const env = { ...process.env, RNR_EXPERIMENTS: engine === "direct" ? "direct-commit" : "" };
    for (const key of [
      "RNR_PERF_TRACE",
      "RNR_STARTUP_TRACE",
      "RNR_DISABLE_MASK_REPAINT",
      "RNR_TEXT_RASTER_CACHE_MIB",
    ])
      delete env[key];
    run(
      process.execPath,
      [join(runtime, "bin/react-native-roku.mjs"), "build"],
      join(out, engine + "-build.log"),
      stage,
      env,
    );
    const graph = JSON.parse(
      readFileSync(join(stage, ".roku/src/generated/frontend.metafile.json"), "utf8"),
    );
    const directFrontend = Object.keys(graph.inputs).some((name) =>
      /src\/direct\/index\.ts$/.test(name),
    );
    assert.equal(directFrontend, engine === "direct", "Packed frontend engine");
    const zip = join(out, engine + ".zip");
    cpSync(join(stage, "dist/roku-app.zip"), zip);
    archives[engine] = createHash("sha256").update(readFileSync(zip)).digest("hex");
    const source = execFileSync("unzip", ["-p", zip, "source/compiled/index.js"], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    writeFileSync(join(out, engine + "-sdk-original.js"), source);
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}

const journeys = JSON.parse(readFileSync(join(out, "journeys.json"), "utf8"));
async function measure(engine, height, census = false) {
  const directory = join(out, `${engine}${census ? "-census" : ""}-${height}`);
  mkdirSync(directory);
  const log = join(directory, "arm.log");
  const program = join(directory, "program.js");
  const archive = readFileSync(join(out, engine + "-sdk-original.js"), "utf8");
  writeFileSync(
    program,
    await hermesProgram({ runtime, archive, journeys, engine, height, cycles, census }),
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
  const home = checkpoints.filter((row) => row.screen === "home");
  assert.deepEqual(
    home.map((row) => row.cycle),
    [5, 10],
    log,
  );
  return home;
}

const checkpoints = [];
for (const height of [720, 1080]) {
  const planned = await measure("planned", height);
  const direct = await measure("direct", height);
  const census = await measure("direct", height, true);
  for (const [index, home] of census.entries()) {
    const { registered, liveRetired, liveReattached } = home.retired;
    assert.ok(
      Number.isInteger(registered) && registered > 0,
      "The retirement census must be populated",
    );
    assert.ok(Number.isInteger(liveRetired) && liveRetired >= 0 && liveRetired <= registered);
    const plannedBytes = planned[index].stats.js_allocatedBytes;
    const directBytes = direct[index].stats.js_allocatedBytes;
    assert.ok(Number.isFinite(plannedBytes) && Number.isFinite(directBytes));
    const deltaBytes = directBytes - plannedBytes;
    checkpoints.push({
      height,
      cycle: home.cycle,
      plannedBytes,
      directBytes,
      deltaBytes,
      registered,
      liveRetired,
      liveReattached,
      heapPass: deltaBytes <= limitBytes,
      retirementPass: liveRetired === 0,
    });
  }
}
const passed = checkpoints.every((point) => point.heapPass && point.retirementPass);
const report = JSON.stringify(
  { runtime: revision, archives, limitBytes, status: passed ? "pass" : "fail", checkpoints },
  null,
  2,
);
writeFileSync(join(out, "gate.json"), report + "\n");
console.log(report);
process.exitCode = passed ? 0 : 1;
