import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { defaultAppsRoot, loadApps } from "./north-star.mjs";
import { countLines } from "./player-roku-metric.mjs";

const commitPattern = /^[0-9a-f]{40}$/;
const shaPattern = /^[0-9a-f]{64}$/;
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const git = (directory, ...args) =>
  execFileSync("git", args, { cwd: directory, maxBuffer: 32 << 20 });
const inventoryPath = (file) =>
  !file.startsWith("vendor/") && !file.split("/").includes("node_modules");

/** Count the committed tree, including the config file's physical lines. */
export function playerRokuLines(directory, reference) {
  const commit = git(
    directory,
    "rev-parse",
    "--verify",
    "--end-of-options",
    reference + "^{commit}",
  )
    .toString()
    .trim();
  const paths = git(directory, "ls-tree", "-r", "--name-only", "-z", commit)
    .toString()
    .split("\0")
    .filter((file) => file && inventoryPath(file));
  const categories = { rokuFiles: {}, config: {}, platformChecks: {} };
  let moduleOverrides = 0;
  for (const file of paths) {
    const name = basename(file);
    if (!name.includes(".roku.") && name !== "roku.config.json") continue;
    const bytes = git(directory, "show", commit + ":" + file);
    const lines = countLines(bytes);
    if (name === "roku.config.json") {
      categories.config[file] = lines;
      moduleOverrides += Object.keys(JSON.parse(bytes.toString("utf8")).modules ?? {}).length;
    } else categories.rokuFiles[file] = lines;
  }
  const grep = spawnSync(
    "git",
    [
      "grep",
      "-I",
      "-c",
      "-z",
      "-E",
      "-e",
      `Platform[.]OS[[:space:]]*===[[:space:]]*(["']roku["'])`,
      commit,
      "--",
      "*.ts",
      "*.tsx",
      "*.js",
      "*.jsx",
      "*.mjs",
      "*.cjs",
    ],
    { cwd: directory, encoding: "utf8", maxBuffer: 32 << 20 },
  );
  if (grep.error) throw grep.error;
  if (![0, 1].includes(grep.status)) throw Error(grep.stderr.trim() || "git grep failed");
  for (let start = 0; start < grep.stdout.length;) {
    const separator = grep.stdout.indexOf("\0", start);
    const end = grep.stdout.indexOf("\n", separator + 1);
    const file = grep.stdout.slice(start, separator).slice(commit.length + 1);
    if (inventoryPath(file) && !Object.hasOwn(categories.rokuFiles, file))
      categories.platformChecks[file] = Number(grep.stdout.slice(separator + 1, end));
    start = end + 1;
  }
  const files = Object.values(categories).flatMap(Object.entries);
  return {
    reference,
    commit,
    files: files.length,
    lines: files.reduce((sum, [, count]) => sum + (count ?? 0), 0),
    moduleOverrides,
    categories,
  };
}

const passedJourneys = (journeys) =>
  Array.isArray(journeys) &&
  journeys.length > 0 &&
  journeys.every((journey) => {
    // The host keeps raw steps directly. Device lab receipts summarize them in
    // steps and retain the actual observations in detail.
    const steps = Array.isArray(journey.steps) ? journey.steps : journey.detail;
    return (
      journey.status === "passed" &&
      steps?.length > 0 &&
      steps.every((step) => step.status === "passed")
    );
  });
const runtimeMatches = (commit, runtime) =>
  commitPattern.test(commit ?? "") && (!runtime || commit.startsWith(runtime));

function hostEvidence(app, file, runtime) {
  return file.rows.flatMap((row) => {
    const source = row.sourceAfter;
    if (
      row.app !== app.id ||
      row.commit !== app.commit ||
      source?.head !== app.commit ||
      !Array.isArray(source.modified) ||
      source.modified.some((line) => line !== "?? " + join(app.appDir, "roku.config.json")) ||
      !runtimeMatches(row.framework, runtime)
    )
      return [];
    const built = row.built === true && shaPattern.test(row.sha256 ?? "");
    const fresh = row.render?.status === "ok" && row.render.nodes > 0 && !row.render.rejections;
    const scenarios = Object.entries(row.scenarios ?? {}).filter(
      ([, scenario]) =>
        scenario.nodes > 0 && !scenario.rejections && passedJourneys(scenario.journeys),
    );
    const freshPassed =
      (fresh && passedJourneys(row.journeys)) ||
      scenarios.some(([, scenario]) => !scenario.hostFixture);
    return [
      {
        source: file.file,
        runtime: row.framework,
        sha256: row.sha256,
        built,
        ran: built && (fresh || scenarios.length > 0),
        passed: built && (freshPassed || scenarios.length > 0),
        freshPassed: built && freshPassed,
        scenarios: scenarios.map(([name]) => name),
      },
    ];
  });
}

// Avoid descending into checkouts, dependency trees or unrelated symlink targets.
function* evidenceFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory() && !["node_modules", ".git", ".roku"].includes(entry.name))
      yield* evidenceFiles(file);
    else if (
      entry.isFile() &&
      (entry.name === "results.jsonl" ||
        entry.name === "report.json" ||
        entry.name === "registered.json" ||
        /^recomputed-chunk-\d+[.]json$/.test(entry.name) ||
        /(?:^queue.*|[.]queue)[.]json$/.test(entry.name))
    )
      yield file;
  }
}

function journalRecords(file) {
  const lines = readFileSync(file, "utf8").split("\n");
  return lines.flatMap((line, index) => {
    if (!line.trim()) return [];
    try {
      return [{ row: JSON.parse(line), source: file, line: index + 1 }];
    } catch (error) {
      if (index === lines.length - 1) return []; // A live writer may be appending its last line.
      throw Error(`Invalid device journal ${file}:${index + 1}`, { cause: error });
    }
  });
}

const registrationKey = (row) =>
  [
    row.id,
    row.commits?.app,
    row.commits?.rnr,
    row.sha256,
    row.journeysSha256,
    row.appConfigSha256,
  ].join("/");

// Launch snapshot requests seal their registration and record the actual lab
// report in a recomputed chunk. Their candidate never appears in results.jsonl.
function snapshotRecords(file, readReport) {
  const directory = dirname(file);
  const registration = join(directory, "registered.json");
  const seal = join(directory, "registered.sha256");
  if (
    !existsSync(registration) ||
    !existsSync(seal) ||
    readFileSync(seal, "utf8").trim() !== sha256(registration)
  )
    return [];
  const { captures } = readJson(registration);
  if (!Array.isArray(captures)) return [];
  const results = readJson(file).results ?? {};
  return captures.flatMap((capture) => {
    const journey = capture.precedingJourney;
    if (
      capture.type !== "capture" ||
      capture.protocol !== "lab-launch-snapshot" ||
      journey?.type !== "journey" ||
      journey.id !== capture.id ||
      journey.sha256 !== capture.sha256 ||
      journey.journeysSha256 !== capture.planSha256 ||
      journey.commits?.app !== capture.commits?.app ||
      journey.commits?.rnr !== capture.commits?.rnr
    )
      return [];
    const result = results[capture.id];
    const receipt = result?.deviceEvidence;
    const report = typeof receipt === "string" ? readReport(receipt) : undefined;
    if (!report || typeof report.app?.path !== "string") return [];
    return [
      {
        source: file,
        launch: journey,
        row: {
          ...journey,
          role: "candidate",
          ok: result.verdict === "pass",
          appConfig: join(report.app.path, "roku.config.json"),
          sample: { receipt },
        },
      },
    ];
  });
}

function deviceInput(sources) {
  const files = new Set();
  for (const source of sources) {
    if (!existsSync(source)) continue;
    for (const file of statSync(source).isDirectory() ? evidenceFiles(source) : [source])
      files.add(realpathSync(file));
  }
  const journals = [];
  const queue = new Map();
  const reports = new Map();
  const reportsByZip = new Map();
  function readReport(file) {
    if (!file || !existsSync(file)) return undefined;
    file = realpathSync(file);
    if (reports.has(file)) return reports.get(file);
    const report = readJson(file);
    if (report.schema !== "react-native-roku-lab-device/v1") return undefined;
    reports.set(file, report);
    const sha = report.build?.zipSha256;
    if (!reportsByZip.has(sha)) reportsByZip.set(sha, []);
    reportsByZip.get(sha).push({ file, report });
    return report;
  }
  for (const file of [...files].sort()) {
    if (file.endsWith(".jsonl")) journals.push(...journalRecords(file));
    else if (basename(file) === "report.json") readReport(file);
    else if (/^recomputed-chunk-\d+[.]json$/.test(basename(file)))
      journals.push(...snapshotRecords(file, readReport));
    else {
      const { entries } = readJson(file);
      for (const row of Array.isArray(entries) ? entries : [])
        if (row.type === "journey") queue.set(registrationKey(row), row);
    }
  }
  return { journals, queue, readReport, reportsByZip };
}

function deviceEvidence(app, input, runtime, zipDigests) {
  return input.journals.flatMap(({ row, source, line, launch }) => {
    if (
      row.commits?.app !== app.commit ||
      !runtimeMatches(row.commits.rnr, runtime) ||
      row.role !== "candidate" ||
      !shaPattern.test(row.sha256 ?? "") ||
      !shaPattern.test(row.journeysSha256 ?? "")
    )
      return [];
    const registration = launch ?? input.queue.get(registrationKey(row));
    if (!registration || !Array.isArray(registration.names) || !registration.names.length)
      return [];
    // Request registrations can point to a staged lab application rather than a live
    // source checkout. The queue copies its config into the run and fences it by hash.
    const config = row.appConfig;
    if (
      !registration.appSource &&
      (!registration.app ||
        !config ||
        !shaPattern.test(row.appConfigSha256 ?? "") ||
        !existsSync(config) ||
        sha256(config) !== row.appConfigSha256)
    )
      return [];
    const direct = row.sample?.receipt ?? (row.runDir && join(row.runDir, "lab/report.json"));
    let file = direct;
    let report = input.readReport(file);
    if (!report) {
      // Older journals omit the failed run directory. Match the same ZIP and time window.
      const candidates = (input.reportsByZip.get(row.sha256) ?? []).filter(
        ({ report }) =>
          Date.parse(report.startedAt) / 1000 >= row.started - 1 &&
          Date.parse(report.finishedAt) / 1000 <= row.finished + 1,
      );
      if (candidates.length === 1) ({ file, report } = candidates[0]);
    }
    if (report?.build?.zipSha256 !== row.sha256) report = undefined;
    const plan = report?.app?.journeysFile ?? row.journeysFile;
    if (report && (!plan || !existsSync(plan) || sha256(plan) !== row.journeysSha256))
      report = undefined;
    const zip = row.zip ?? registration.zip;
    if (!report && zip && !zipDigests.has(zip))
      zipDigests.set(zip, existsSync(zip) ? sha256(zip) : null);
    const built = Boolean(report || zipDigests.get(zip) === row.sha256);
    const journeys = report?.journeys ?? [];
    const selected = registration.names.map((name) =>
      journeys.find((journey) => journey.name === name),
    );
    const passed = selected.every(Boolean) && passedJourneys(selected);
    const ready = Number.isFinite(report?.startup?.launchToReadyMs);
    return [
      {
        source: line === undefined ? source : `${source}:${line}`,
        receipt: report ? file : null,
        runtime: row.commits.rnr,
        sha256: row.sha256,
        built,
        ran: built && (ready || passed),
        passed: built && passed,
        queuePassed: row.ok === true,
        journeys: selected.map((entry) =>
          entry ? { name: entry.name, status: entry.status } : null,
        ),
      },
    ];
  });
}

const totals = (rows, field, measures) =>
  Object.fromEntries(
    measures.map((measure) => [
      measure,
      rows.filter((row) => row[field].some((evidence) => evidence[measure])).length,
    ]),
  );

export function measureNorthStar({ apps, host, devices, runtime }) {
  const hostFiles = host
    .filter(existsSync)
    .map((file) => ({ file, rows: readJson(file).apps ?? [] }));
  const device = deviceInput(devices);
  const zipDigests = new Map();
  const rows = apps.map((app) => ({
    id: app.id,
    commit: app.commit,
    host: hostFiles.flatMap((file) => hostEvidence(app, file, runtime)),
    device: deviceEvidence(app, device, runtime, zipDigests),
  }));
  return {
    runtime: runtime ?? null,
    pinned: rows.length,
    host: totals(rows, "host", ["built", "ran", "passed", "freshPassed"]),
    device: totals(rows, "device", ["built", "ran", "passed"]),
    apps: rows,
  };
}

export function main(argv = process.argv.slice(2)) {
  const options = (name) =>
    argv
      .filter((arg) => arg.startsWith("--" + name + "="))
      .map((arg) => arg.slice(name.length + 3));
  if (argv.includes("--help")) {
    console.log(
      "Usage: pnpm north-star:metric --player=DIR --commit=REF [--commit=REF] [--runtime=SHA] [--host=FILE] [--device=DIR|FILE] [--json]",
    );
    return;
  }
  const player = resolve(options("player")[0] ?? join(defaultAppsRoot(), "../../..", "player"));
  const runtime = options("runtime")[0];
  if (runtime && !/^[0-9a-f]{7,40}$/.test(runtime)) throw Error("--runtime needs a commit SHA");
  const host = options("host");
  const devices = options("device");
  const commits = options("commit");
  const local = join(player, ".local");
  const device = join(local, "burn2-device");
  const report = {
    ...measureNorthStar({
      apps: loadApps(),
      host: host.length
        ? host.map((file) => resolve(file))
        : [join(local, "astra-burn/session/north-star-host/host-results.json")],
      devices: devices.length
        ? devices.map((file) => resolve(file))
        : [
            join(player, "../.local/test-later"),
            device,
            join(device, "stage2-work/device/campaign"),
          ],
      runtime,
    }),
    player: (commits.length ? commits : ["HEAD"]).map((reference) =>
      playerRokuLines(player, reference),
    ),
  };
  if (argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(
    report.runtime
      ? `Runtime ${report.runtime}`
      : "Historical evidence from multiple runtime revisions",
  );
  for (const [label, counts] of [
    ["Host", report.host],
    ["TV", report.device],
  ]) {
    console.log(
      `${label}: ${counts.built}/${report.pinned} built, ${counts.ran}/${report.pinned} ran, ${counts.passed}/${report.pinned} passed a journey set`,
    );
  }
  for (const row of report.player)
    console.log(
      `Player ${row.commit.slice(0, 8)}: ${row.files} files, ${row.lines} Roku-specific lines, ${row.moduleOverrides} module overrides`,
    );
}

if (import.meta.main) main();
