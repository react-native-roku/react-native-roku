import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { measureNorthStar, playerRokuLines } from "./north-star-metric.mjs";

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "north-star-metric-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const write = (name, contents) => {
    const file = join(directory, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
    return file;
  };
  return {
    directory,
    write,
    json: (name, document) => write(name, JSON.stringify(document)),
  };
}

test("counts only committed Roku files, config and matching platform lines without overlap", (t) => {
  const f = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: f.directory, stdio: "pipe" });
  git("init", "-q");
  f.write("inputs/Audio.roku.ts", 'const native = Platform.OS === "roku";\nexport { native };');
  f.write("inputs/logo.roku.png", Uint8Array.of(0, 1, 2));
  f.write("inputs/common.ts", "if (Platform.OS === 'roku') f();\nif (Platform.OS==='roku') g();\n");
  f.write("inputs/more.tsx", 'const flag = Platform.OS === "roku";\n');
  f.write("inputs/plain.ts", "const flag = Platform.OS === 'ios';\n");
  f.write("vendor/Noise.roku.ts", "if (Platform.OS === 'roku') f();\n");
  f.write("notes.md", "Platform.OS === 'roku'\n");
  f.write("apps/tv/roku.config.json", '{\n  "modules": { "lib": "./alias.js" }\n}\n');
  git("add", ".");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-qm",
    "base",
  );
  const pin = git("rev-parse", "HEAD").toString().trim();
  f.write("inputs/common.ts", "current checkout changes are outside the committed tree");
  const result = playerRokuLines(f.directory, pin.slice(0, 8));
  assert.deepEqual(result, {
    reference: pin.slice(0, 8),
    commit: pin,
    files: 5,
    lines: 8,
    moduleOverrides: 1,
    categories: {
      rokuFiles: { "inputs/Audio.roku.ts": 2, "inputs/logo.roku.png": null },
      config: { "apps/tv/roku.config.json": 3 },
      platformChecks: { "inputs/common.ts": 2, "inputs/more.tsx": 1 },
    },
  });
});

test("separates host and TV evidence and requires every registered journey in one receipt", (t) => {
  const f = fixture(t);
  const apps = [
    { id: "fresh", commit: "1".repeat(40), appDir: "." },
    { id: "cached", commit: "2".repeat(40), appDir: "tv" },
    { id: "dirty", commit: "3".repeat(40), appDir: "." },
  ];
  const frameworks = ["a".repeat(40), "b".repeat(40), "a".repeat(40)];
  const pass = (name) => ({ name, status: "passed", steps: [{ status: "passed" }] });
  const host = f.json("host.json", {
    apps: apps.map((app, index) => ({
      app: app.id,
      commit: app.commit,
      framework: frameworks[index],
      built: true,
      sha256: "1".repeat(64),
      sourceAfter: {
        head: app.commit,
        modified: [[], ["?? tv/roku.config.json"], [" M App.tsx"]][index],
      },
      render: { status: "ok", nodes: 3 },
      journeys: index === 1 ? [] : [pass("open")],
      ...(index === 1 && {
        scenarios: {
          cached: { hostFixture: "catalog", nodes: 2, journeys: [pass("open")] },
        },
      }),
    })),
  });
  const plan = "{}";
  const planFile = f.write("device/plan.json", plan);
  const journeysSha256 = createHash("sha256").update(plan).digest("hex");
  const config = f.write(
    "device/requests/REQ-fixture-1/plans/roku.config.json",
    '{"entry":"App.tsx"}',
  );
  const appConfigSha256 = createHash("sha256").update('{"entry":"App.tsx"}').digest("hex");
  const entries = apps.slice(0, 2).map((app, index) => ({
    id: app.id,
    type: "journey",
    ...(index === 0 ? { appSource: "/app/" + app.id } : { app: dirname(config), appConfigSha256 }),
    commits: { app: app.commit, rnr: frameworks[index] },
    sha256: String(index + 1).repeat(64),
    names: ["open", "back"],
    journeysSha256,
  }));
  f.json("device/queue-verify.json", { entries: [entries[0]] });
  f.json("device/requests/REQ-fixture-1/registered.json", { entries: [entries[1]] });
  const rows = entries.map((entry, index) => ({
    ...entry,
    role: "candidate",
    started: 1,
    finished: 5,
    // The outer result can include restoration. The metric counts journey observations.
    ok: index === 1,
    journeysFile: planFile,
    ...(index === 1 ? { appConfig: config } : {}),
    sample: {
      receipt: f.json("device/run-" + index + "/report.json", {
        schema: "react-native-roku-lab-device/v1",
        startedAt: "1970-01-01T00:00:02.000Z",
        finishedAt: "1970-01-01T00:00:04.000Z",
        build: { zipSha256: entry.sha256 },
        app: { journeysFile: planFile },
        startup: { launchToReadyMs: 800 },
        journeys: (index === 0 ? [pass("open"), pass("back")] : [pass("open")]).map(
          ({ steps, ...journey }) => ({ ...journey, steps: { focus: { n: 1 } }, detail: steps }),
        ),
      }),
    },
  }));
  delete rows[1].sample;
  const unregistered = { ...rows[0], commits: { ...rows[0].commits, app: "4".repeat(40) } };
  f.write(
    "device/results.jsonl",
    [...rows, rows[0], unregistered].map((row) => JSON.stringify(row)).join("\n") + "\n{",
  );
  const input = { apps, host: [host], devices: [join(f.directory, "device")] };
  const report = measureNorthStar(input);
  assert.equal(report.pinned, 3);
  assert.deepEqual(report.host, { built: 2, ran: 2, passed: 2, freshPassed: 1 });
  assert.deepEqual(report.device, { built: 2, ran: 2, passed: 1 });
  assert.equal(report.apps[0].device[0].queuePassed, false);
  assert.deepEqual(measureNorthStar({ ...input, runtime: "b".repeat(8) }).device, {
    built: 1,
    ran: 1,
    passed: 0,
  });

  f.write("device/requests/REQ-fixture-1/plans/roku.config.json", "tampered");
  assert.deepEqual(measureNorthStar(input).device, { built: 1, ran: 1, passed: 1 });
  f.write("device/plan.json", "tampered");
  assert.deepEqual(measureNorthStar(input).device, { built: 0, ran: 0, passed: 0 });
});

test("reads a sealed launch snapshot paired with its recomputed device receipt", (t) => {
  const f = fixture(t);
  const app = { id: "catalog-app", commit: "4".repeat(40), appDir: "." };
  const rnr = "5".repeat(40);
  const digest = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
  const request = "device/requests/REQ-fixture-2";
  const config = f.json(request + "/lab-launch-snapshot/inputs/roku.config.json", {
    entry: "App.tsx",
  });
  const plan = f.json(request + "/lab-launch-snapshot/inputs/journeys.json", { journeys: {} });
  const zip = f.write(request + "/candidate.zip", "archive bytes");
  const launch = {
    id: "REQ-fixture-2",
    type: "journey",
    zip,
    sha256: digest(zip),
    names: ["open", "back"],
    commits: { app: app.commit, rnr },
    app: dirname(config),
    appConfigSha256: digest(config),
    journeysFile: plan,
    journeysSha256: digest(plan),
  };
  const registration = f.json(request + "/registered.json", {
    entries: [],
    captures: [
      {
        id: launch.id,
        type: "capture",
        protocol: "lab-launch-snapshot",
        zip,
        sha256: launch.sha256,
        commits: launch.commits,
        plan,
        planSha256: launch.journeysSha256,
        precedingJourney: launch,
      },
    ],
  });
  f.write(request + "/registered.sha256", digest(registration) + "\n");
  const report = f.json(request + "/lab-launch-snapshot/runs/test/lab/report.json", {
    schema: "react-native-roku-lab-device/v1",
    build: { zipSha256: launch.sha256 },
    app: { path: dirname(config), journeysFile: plan },
    startup: { launchToReadyMs: 900 },
    journeys: launch.names.map((name) => ({
      name,
      status: "passed",
      steps: { key: { n: 1 } },
      detail: [{ status: "passed" }],
    })),
  });
  const recomputed = f.json(request + "/recomputed-chunk-1.json", {
    results: { [launch.id]: { verdict: "pass", deviceEvidence: report } },
  });
  const input = { apps: [app], host: [], devices: [join(f.directory, "device")] };
  const metrics = measureNorthStar(input);
  assert.deepEqual(metrics.device, { built: 1, ran: 1, passed: 1 });
  assert.equal(metrics.apps[0].device[0].source, realpathSync(recomputed));
  assert.equal(realpathSync(metrics.apps[0].device[0].receipt), realpathSync(report));
  assert.deepEqual(measureNorthStar({ ...input, runtime: "6".repeat(8) }).device, {
    built: 0,
    ran: 0,
    passed: 0,
  });
  f.write(request + "/lab-launch-snapshot/inputs/roku.config.json", "tampered");
  assert.deepEqual(measureNorthStar(input).device, { built: 0, ran: 0, passed: 0 });
  f.json(request + "/lab-launch-snapshot/inputs/roku.config.json", { entry: "App.tsx" });
  f.write(request + "/registered.sha256", "0".repeat(64));
  assert.deepEqual(measureNorthStar(input).device, { built: 0, ran: 0, passed: 0 });
});
