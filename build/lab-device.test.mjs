import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, readPreviousReport, runLabDevice } from "../scripts/lab-device.mjs";
import { traceMarkers } from "../scripts/lab/traceAdapter.mjs";
import { md5, PASSWORD, startFakeRoku } from "./lab-fake-roku.mjs";

const graph = {
  start: "profile:0",
  moves: {
    "profile:0": { Right: ["profile:1", 30], Select: ["card:0:0", 120] },
    "profile:1": { Left: ["profile:0", 30] },
    "card:0:0": { Select: ["detail:play", 80], Right: ["card:0:1", 20] },
    "card:0:1": { Left: ["card:0:0", 20] },
    "detail:play": { Back: ["card:0:0", 60] },
  },
};
const document = {
  schema: "react-native-roku-journeys/v1",
  journeys: {
    "pick-profile": {
      start: "profile:0",
      steps: [
        { key: "Right", expect: "profile:1", label: "profile-move" },
        { key: "Left", expect: "profile:0", label: "profile-move" },
        { key: "Select", expect: "card:0:0", label: "enter-home" },
      ],
    },
    "open-back": {
      requires: ["pick-profile"],
      start: "card:0:0",
      repeat: 2,
      steps: [
        { key: "Select", expect: "detail:play", label: "open" },
        { wait: 50, expect: "detail:play" },
        { key: "Back", expect: "card:0:0", label: "back" },
      ],
    },
  },
};

function workspace(t, { traced = false, journeys = document } = {}) {
  const root = mkdtempSync(join(tmpdir(), "roku-lab-device-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, "app");
  mkdirSync(app);
  writeFileSync(
    join(app, "roku.config.json"),
    JSON.stringify({ name: "Fixture", entry: "src/App.tsx" }),
  );
  writeFileSync(join(app, "journeys.json"), JSON.stringify(journeys));
  const make = (name, title, compiled) => {
    const dir = join(root, name + "-files");
    mkdirSync(join(dir, "source/compiled"), { recursive: true });
    writeFileSync(join(dir, "manifest"), `title=${title}\n`);
    writeFileSync(join(dir, "source/compiled/index.js"), compiled);
    const zip = join(root, name + ".zip");
    execFileSync("zip", ["-qr", "-X", zip, "."], { cwd: dir });
    return zip;
  };
  const channel = make(
    "channel",
    "Lab Fixture",
    traced ? JSON.stringify(traceMarkers) : "// ordinary program",
  );
  const rollback = make("rollback", "Lab Starter", "// starter\n");
  return {
    root,
    channel,
    rollback,
    traced,
    titles: {
      [md5(readFileSync(channel))]: "Lab Fixture",
      [md5(readFileSync(rollback))]: "Lab Starter",
    },
    leases: join(root, "leases"),
  };
}

const quick = {
  pollMs: 5,
  journeyTimeoutMs: 400,
  quietMs: 0,
  settleMs: 20,
  timeoutMs: 3000,
  log: () => {},
};
const run = (files, roku, extra = {}) =>
  runLabDevice({
    ...quick,
    ...roku.ports,
    app: "app",
    root: files.root,
    zip: files.channel,
    host: "127.0.0.1",
    password: PASSWORD,
    leaseDirectory: files.leases,
    output: join(files.root, "out"),
    ...extra,
  });

test("the lab sideloads, runs journeys with focus checks and writes a report and restores the device", async (t) => {
  const files = workspace(t);
  const roku = await startFakeRoku({
    graph,
    titles: files.titles,
    installedZip: readFileSync(files.rollback),
    initialApp: "dev",
  });
  t.after(() => roku.close());
  const outcome = await run(files, roku, { rollback: files.rollback });
  const { report } = outcome;
  assert.deepEqual(report.failures, []);
  assert.equal(report.status, "passed");
  assert.match(report.build.zipSha256, /^[0-9a-f]{64}$/);
  assert.equal(report.build.traced, false);
  assert.deepEqual(
    report.steps.map((step) => [step.name, step.status]),
    [
      ["check device", "passed"],
      ["connect debug console", "passed"],
      ["sideload channel", "passed"],
      ["launch channel", "passed"],
      ["run journeys", "passed"],
    ],
  );
  assert.deepEqual(roku.state.droppedKeys, [], "no key before the channel is ready");
  // Only the journeys' keys were pressed: no Back or Home to close a channel whose screen is unknown.
  assert.deepEqual(
    roku.state.keys.map((press) => press.key),
    ["Right", "Left", "Select", "Select", "Back", "Select", "Back"],
  );
  assert.deepEqual(roku.state.refusedKeys, []);
  assert.ok(roku.state.terminated >= 1, "channels are ended through ECP");
  assert.equal(roku.state.installed.md5, md5(readFileSync(files.rollback)), "rollback reinstalled");
  assert.equal(report.restoration.foreground, "rollback channel");
  assert.deepEqual(readdirSync(files.leases), [], "the device lease is released");
  assert.deepEqual(
    report.journeys.map((journey) => [journey.name, journey.setup]),
    [
      ["pick-profile", false],
      ["open-back", false],
    ],
  );
  const open = report.journeys[1].steps.open;
  assert.equal(open.n, 2);
  assert.ok(open.median >= 80 && open.median < 400, `open took ${open.median}`);
  const home = report.journeys[0].steps["enter-home"];
  assert.ok(home.median >= 120, `entering Home took ${home.median}`);
  assert.ok(report.steps[3].launchToReadyMs >= 0);
  for (const name of ["report.json", "report.txt", "console.json"])
    assert.ok(existsSync(join(files.root, "out", name)), name);
  assert.match(readFileSync(join(files.root, "out/report.txt"), "utf8"), /open-back: passed/);
  assert.ok(!JSON.stringify(report).includes("FAKE12345678"), "the serial number stays private");
  assert.equal(readPreviousReport(join(files.root, "out")).status, "passed");
});

test("a journey that cannot reach its focus fails the run, presses nothing more and still restores the device", async (t) => {
  const files = workspace(t);
  const broken = structuredClone(graph);
  delete broken.moves["card:0:0"].Select;
  const roku = await startFakeRoku({ graph: broken, titles: files.titles, initialApp: "home" });
  t.after(() => roku.close());
  const outcome = await run(files, roku, { journeys: ["open-back"] });
  assert.equal(outcome.report.status, "failed");
  const failed = outcome.report.journeys.find((journey) => journey.name === "open-back");
  assert.equal(failed.status, "failed");
  assert.match(
    failed.failure,
    /Select did not reach detail:play within \d+ ms \(focus is card:0:0\)/,
  );
  assert.ok(outcome.report.failures.some((message) => /run journeys: .*detail:play/.test(message)));
  assert.equal(roku.state.active, "home", "the device is left on Home");
  assert.deepEqual(readdirSync(files.leases), []);
  assert.match(
    readFileSync(join(files.root, "out/report.txt"), "utf8"),
    /Lab device report: Fixture \(failed\)/,
  );
});

test("--trace uses the prebuilt ZIP and the report carries per-key commit windows", async (t) => {
  const files = workspace(t, { traced: true });
  let step = 0;
  const roku = await startFakeRoku({
    graph,
    titles: files.titles,
    fallbackTitle: "Lab Fixture",
    onAcceptedKey: ({ key, writeConsole }) => {
      // What the renderer logs: the key, then a commit and a native pass.
      const at = Date.now();
      writeConsole(`RNR_K ${key === "Select" ? "OK" : key.toLowerCase()} true ${at}`);
      writeConsole(`RNR_T react-commit-start ${at + 2}`);
      writeConsole(`RNR_T react-commit-end s=true n=12 ${at + 10}`);
      writeConsole(`RNR_T prepared-p${++step} ${at + 11}`);
      writeConsole(`RNR_T solved-p${step} ${at + 16}`);
    },
  });
  t.after(() => roku.close());
  const outcome = await run(files, roku, { journeys: ["open-back"], trace: true });
  const { report } = outcome;
  assert.equal(report.status, "passed", report.failures.join("; "));
  assert.equal(report.build.traced, true);
  assert.equal(md5(readFileSync(files.channel)), roku.state.installed.md5);
  assert.deepEqual(
    report.journeys.map((journey) => [journey.name, journey.setup]),
    [
      ["pick-profile", true],
      ["open-back", false],
    ],
    "the required journey ran first, as setup",
  );
  assert.equal(report.trace.windows.length, 7);
  const open = report.trace.windows.find((window) => window.step === "open");
  assert.deepEqual([open.commits, open.structuralCommits, open.passes, open.solveMs], [1, 1, 1, 5]);
  assert.match(
    readFileSync(join(files.root, "out/report.txt"), "utf8"),
    /Trace \(built-in renderer/,
  );
  await assert.rejects(
    run(files, roku, {
      zip: files.rollback,
      output: join(files.root, "invalid-trace"),
      trace: true,
    }),
    /RNR_PERF_TRACE/,
  );
});

test("--compare reports slower and faster steps against an earlier report", async (t) => {
  const files = workspace(t);
  const roku = await startFakeRoku({ graph, titles: files.titles });
  t.after(() => roku.close());
  const first = await run(files, roku, {
    journeys: ["open-back"],
    output: join(files.root, "first"),
  });
  // The earlier run was much faster than this one will be.
  const earlier = structuredClone(first.report);
  for (const journey of earlier.journeys)
    for (const stats of Object.values(journey.steps))
      Object.assign(stats, { median: 10, min: 10, p95: 10, max: 10 });
  mkdirSync(join(files.root, "earlier"));
  writeFileSync(join(files.root, "earlier/report.json"), JSON.stringify(earlier));
  const second = await run(files, roku, {
    journeys: ["open-back"],
    output: join(files.root, "second"),
    compare: join(files.root, "earlier"),
  });
  assert.ok(second.comparison.regressions.includes("open-back/open"));
  assert.match(second.text, /Slower than the previous run/);
  assert.equal(
    JSON.parse(readFileSync(join(files.root, "second/report.json"))).comparison.rows.length > 0,
    true,
  );
});

test("a dry run builds nothing on the device and validates the journeys", async (t) => {
  const files = workspace(t);
  const outcome = await runLabDevice({
    app: "app",
    root: files.root,
    zip: files.channel,
    dryRun: true,
    output: join(files.root, "dry"),
    log: () => {},
  });
  assert.equal(outcome.report, null);
  assert.deepEqual(outcome.names, ["pick-profile", "open-back"]);
  writeFileSync(
    join(files.root, "app/journeys.json"),
    JSON.stringify({
      ...document,
      journeys: { bad: { start: "a", steps: [{ key: "Home", expect: "a" }] } },
    }),
  );
  await assert.rejects(
    runLabDevice({
      app: "app",
      root: files.root,
      zip: files.channel,
      dryRun: true,
      output: join(files.root, "dry2"),
      log: () => {},
    }),
    /never Home/,
  );
});

test("the command line asks for the device settings and refuses bad options before touching anything", async () => {
  const errors = [];
  const original = console.error;
  console.error = (message) => errors.push(String(message));
  try {
    assert.equal(await main(["--app=examples/tv-reference"], {}), 2);
    assert.match(errors[0], /needs ROKU_HOST and ROKU_DEV_PASSWORD/);
    assert.equal(await main(["--poll-ms=-1"], { ROKU_HOST: "x", ROKU_DEV_PASSWORD: "y" }), 2);
    assert.equal(await main(["--timeout-ms=0"], { ROKU_HOST: "x", ROKU_DEV_PASSWORD: "y" }), 2);
    assert.match(errors.at(-1), /--timeout-ms must be a positive number/);
  } finally {
    console.error = original;
  }
});

test("the lab reads advancing ECP media over loopback, returns to its exact opener, and records closed playback", async (t) => {
  const files = workspace(t);
  const journeysFile = join(files.root, "movie.json");
  writeFileSync(
    journeysFile,
    JSON.stringify({
      schema: document.schema,
      journeys: {
        resume: {
          start: "card",
          steps: [
            { key: "Select", expect: { playback: "advancing" }, timeoutMs: 3500 },
            { key: "Back", expect: "card", timeoutMs: 3500 },
            { playback: "closed" },
          ],
        },
      },
    }),
  );
  let began;
  const roku = await startFakeRoku({
    graph: {
      start: "card",
      moves: { card: { Select: ["video", 10] }, video: { Back: ["card", 10] } },
    },
    titles: files.titles,
    installedZip: readFileSync(files.rollback),
    onAcceptedKey: ({ key }) => {
      began = key === "Select" ? Date.now() : null;
    },
    mediaPlayer: () =>
      began
        ? `<player state="play" error="false"><position>${Date.now() - began + 600000} ms</position></player>`
        : '<player state="close" error="false"/>',
  });
  t.after(() => roku.close());
  const { report } = await run(files, roku, { journeysFile, rollback: files.rollback });
  assert.equal(report.status, "passed", JSON.stringify(report.failures));
  const [open, back, closed] = report.journeys[0].detail;
  assert.ok(open.playback.last.positionSeconds >= open.playback.first.positionSeconds + 1);
  assert.equal(back.observed, "card");
  assert.equal(closed.playback.last.state, "close");
});
