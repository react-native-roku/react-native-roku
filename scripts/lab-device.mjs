// Build an app from this checkout, sideload it on a Roku, run journeys (key
// sequences with the focus expected after each key) and report how long each
// key took to move focus.
//
//   ROKU_HOST=192.168.1.20 ROKU_DEV_PASSWORD=... \
//     pnpm lab:device --app=examples/tv-reference [--journey=open-back] [--trace] [--compare=PREVIOUS]
//
// Run with --help for every option; docs/dev-loop.md explains the loop.
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { createDeviceSession, sessionDefaults } from "./lib/deviceSession.mjs";
import { holdDeviceLock } from "../benchmarks/navigation/deviceLock.mjs";
import { buildApp, describeBuild, repositoryRoot, resolveApp } from "./lab/app.mjs";
import { readPlayback } from "./lab/playback.mjs";
import { createFocusReader } from "./lab/ecp.mjs";
import { planJourneys, runJourneys, validateJourneys } from "./lab/journeys.mjs";
import { buildReport, compareReports, renderText } from "./lab/report.mjs";
import { captureTimedConsole } from "./lab/timedConsole.mjs";
import { parseTraceLines, verifyTracedZip, traceWindows } from "./lab/traceAdapter.mjs";

export const labDefaults = { pollMs: 40, journeyTimeoutMs: 6000, initialFocusTimeoutMs: 2000 };

/** Read a previous report from a report.json path or the directory holding one. */
export function readPreviousReport(path) {
  const file = statSync(path).isDirectory() ? join(path, "report.json") : path;
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Load and check an app's journeys file. */
export function loadJourneys(path) {
  return validateJourneys(JSON.parse(readFileSync(path, "utf8")));
}

/**
 * Run the lab. Returns { report, comparison, text, output }. `build` and the
 * timed console are injectable for tests; everything else is the real thing.
 */
export async function runLabDevice({
  app: appPath = "examples/tv-reference",
  zip,
  journeys: selected = [],
  journeysFile,
  trace = false,
  compare,
  output,
  rollback,
  host,
  password,
  profile = "production",
  pollMs = labDefaults.pollMs,
  journeyTimeoutMs = labDefaults.journeyTimeoutMs,
  journeyEvidence,
  dryRun = false,
  build = buildApp,
  root = repositoryRoot,
  log = (line) => console.log(line),
  ...sessionOptions
}) {
  const app = resolveApp(appPath, root);
  const document = loadJourneys(journeysFile ?? app.journeys);
  const names = planJourneys(document, selected);
  const previous = compare ? readPreviousReport(compare) : null;
  if (!dryRun && (!host || !password))
    throw Error("The lab needs a Roku host and developer password");
  const folder = resolve(
    output ?? join(root, ".local/lab-device", new Date().toISOString().replaceAll(":", "-")),
  );
  mkdirSync(dirname(folder), { recursive: true });
  mkdirSync(folder);
  const save = (name, content) => writeFileSync(join(folder, name), content, { flag: "wx" });

  const built = zip
    ? describeBuild(resolve(zip), root)
    : await build(app, { profile, root, log, trace });
  if (trace) verifyTracedZip(built.zip);
  const buildInfo = { ...built, zip: undefined, traced: trace };
  const options = { journeys: names, pollMs, trace, profile: built.profile };
  const startedAt = new Date().toISOString();
  if (dryRun) {
    log(
      `dry run: ${app.name} builds to ${built.zip}${built.buildMs ? ` in ${(built.buildMs / 1000).toFixed(1)} s` : ""}; journeys ${names.join(", ")} are valid`,
    );
    return { report: null, built, names, output: folder };
  }

  const report = { steps: [], failures: [] };
  // The lab drives a channel it can't see: end it with ECP, never with blind Back keys.
  const session = createDeviceSession({
    host,
    password,
    zip: built.zip,
    rollback,
    report,
    log,
    exitWith: "terminate",
    captureConsole: captureTimedConsole,
    ...sessionOptions,
  });
  const focus = createFocusReader(session.client, {
    mode: app.config.labFocus,
    observation: () => session.console.snapshot().timed,
    launched: () => session.launchStartedAt,
  });
  const marks = [];
  let results = [],
    outcome,
    runStartedMs = Date.now();
  try {
    await session.checkDevice();
    await session.connectConsole();
    await session.sideload();
    await session.launch();
    const driver = {
      key: (name) => session.client.keypress(name),
      playback: () => readPlayback(session.client),
      // One transient failure of the tree query is not a journey failure.
      focus: async () => {
        try {
          return await focus();
        } catch {
          await sleep(100);
          return focus().catch(() => null);
        }
      },
      screenshot: async (name) => {
        const { data, format } = await session.client.screenshot(password);
        const filename = `${name}.${format}`;
        save(filename, data);
        return filename;
      },
      now: () => performance.now(),
      sleep,
      mark: (event) => marks.push(event),
    };
    let evidenceContext;
    if (journeyEvidence) {
      const consoleLines = () =>
        session.console.snapshot().timed.filter(({ t }) => t >= session.launchStartedAt);
      evidenceContext = {
        consoleLines,
        focus: driver.focus,
        screenshot: driver.screenshot,
        now: driver.now,
        sleep: driver.sleep,
      };
      if (journeyEvidence.beforeKey)
        driver.beforeKey = (details) => journeyEvidence.beforeKey(details, evidenceContext);
      if (journeyEvidence.afterFocus)
        driver.afterFocus = (details) => journeyEvidence.afterFocus(details, evidenceContext);
    }
    await session
      .step("run journeys", async () => {
        runStartedMs = Date.now();
        if (journeyEvidence) options.journeyStartedEpochMs = runStartedMs;
        results = await runJourneys(document, names, driver, {
          pollMs,
          defaultTimeoutMs: journeyTimeoutMs,
          initialFocusTimeoutMs: labDefaults.initialFocusTimeoutMs,
          log,
        });
        const failed = results.filter((result) => result.status !== "passed");
        if (failed.length)
          throw Error(`${failed.map((result) => `${result.name}: ${result.failure}`).join("; ")}`);
        if (journeyEvidence?.observeTailMs) await sleep(journeyEvidence.observeTailMs);
        if (journeyEvidence?.afterRun) await journeyEvidence.afterRun(evidenceContext);
        return { journeys: results.length };
      })
      .catch(() => {});
  } catch {
    // The failing step is already in the report; restore the device below.
  } finally {
    const capture = await session.finish();
    const everything = capture?.timed ?? [];
    // Lines from before the journeys began (an earlier channel's output, startup) stay in console.json.
    const timed = everything.filter((line) => line.t >= runStartedMs);
    const memory = [...everything]
      .reverse()
      .map((line) => /RNR_HOST_MEMORY (\{.*)$/.exec(line.text)?.[1])
      .find(Boolean);
    const traceDocument = trace ? traceWindows(parseTraceLines(timed), marks) : null;
    if (capture) save("console.json", JSON.stringify(capture, null, 2) + "\n");
    const finalReport = buildReport({
      app: { name: app.name, path: appPath, journeysFile: journeysFile ?? "journeys.json" },
      build: buildInfo,
      device: session.report.device ?? null,
      results,
      consoleCapture: capture && {
        lines: timed.map((line) => ({ atMs: line.t - runStartedMs, text: line.text })),
      },
      startup: {
        launchToReadyMs:
          session.report.steps.find((step) => step.name === "launch channel")?.launchToReadyMs ??
          null,
        memory: parseMemory(memory),
      },
      trace: traceDocument,
      startedAt,
      finishedAt: new Date().toISOString(),
      steps: session.report.steps,
      failures: session.report.failures,
      options,
    });
    finalReport.restoration = session.report.restoration ?? null;
    finalReport.consoleSummary = session.report.console ?? null;
    const comparison = previous ? compareReports(finalReport, previous) : null;
    if (comparison) finalReport.comparison = comparison;
    const text = renderText(finalReport, comparison);
    save("report.json", JSON.stringify(finalReport, null, 2) + "\n");
    save("report.txt", text);
    outcome = { report: finalReport, comparison, text, output: folder };
  }
  return outcome;
}

function parseMemory(text) {
  try {
    const { availableKb, usagePercent } = JSON.parse(text);
    return { availableKb, usagePercent };
  } catch {
    return null;
  }
}

const usage = `Usage: ROKU_HOST=... ROKU_DEV_PASSWORD=... pnpm lab:device [options]

  --app=DIR              App directory in this checkout (default examples/tv-reference)
  --journey=NAME         Journey to run (repeatable; default all, in file order)
  --journeys=FILE        Journeys file (default <app>/journeys.json)
  --zip=PATH             Sideload this channel ZIP instead of building the app
  --profile=NAME         production (default) or development
  --trace                Build with renderer tracing and record per-key costs.
                         A supplied --zip must already have tracing enabled.
  --compare=PATH         A previous report.json (or its directory) to compare with
  --output=DIR           New directory for report.json, report.txt and console.json
                         (default .local/lab-device/<time>)
  --rollback=PATH        ZIP currently installed on the device; reinstalled afterwards
  --poll-ms=N            Pause between focus polls (default ${labDefaults.pollMs})
  --timeout-ms=N         How long the sideload and the first React commit may take
                         (default ${sessionDefaults.timeoutMs}); a large app needs more
  --dry-run              Build and check the journeys; do not touch the device
  --fail-on-regression   Exit 1 when --compare finds a slower step

Environment: ROKU_HOST and ROKU_DEV_PASSWORD (the Roku's developer password). ROKU_LEASE_DIR is
the lock directory shared by every job that uses the device (default ~/.roku-leases).
RNR_DEVICE_LOCK=FILE (or a FILE named in ROKU_LEASE_DIR/external-lock) makes it wait on
that OS lock file, which other tools that use the Roku can take as well.`;

export async function main(argv = process.argv.slice(2), env = process.env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      app: { type: "string" },
      journey: { type: "string", multiple: true },
      journeys: { type: "string" },
      zip: { type: "string" },
      profile: { type: "string" },
      trace: { type: "boolean" },
      compare: { type: "string" },
      output: { type: "string" },
      rollback: { type: "string" },
      "poll-ms": { type: "string" },
      "timeout-ms": { type: "string" },
      "dry-run": { type: "boolean" },
      "fail-on-regression": { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(usage);
    return 0;
  }
  if (!values["dry-run"]) {
    const missing = ["ROKU_HOST", "ROKU_DEV_PASSWORD"].filter((name) => !env[name]);
    if (missing.length) {
      console.error(`The lab needs ${missing.join(" and ")} in the environment.\n\n${usage}`);
      return 2;
    }
  }
  const pollMs = values["poll-ms"] === undefined ? labDefaults.pollMs : Number(values["poll-ms"]);
  if (!Number.isFinite(pollMs) || pollMs < 0) {
    console.error("--poll-ms must be a non-negative number");
    return 2;
  }
  const timeoutMs =
    values["timeout-ms"] === undefined ? sessionDefaults.timeoutMs : Number(values["timeout-ms"]);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    console.error("--timeout-ms must be a positive number");
    return 2;
  }
  let outcome;
  try {
    outcome = await runLabDevice({
      app: values.app,
      journeys: (values.journey ?? []).flatMap((value) => value.split(",")).filter(Boolean),
      journeysFile: values.journeys,
      zip: values.zip,
      profile: values.profile,
      trace: values.trace,
      compare: values.compare,
      output: values.output,
      rollback: values.rollback,
      host: env.ROKU_HOST,
      password: env.ROKU_DEV_PASSWORD,
      pollMs,
      timeoutMs,
      dryRun: values["dry-run"],
    });
  } catch (error) {
    console.error(`The lab could not run: ${error.message}`);
    return 1;
  }
  if (!outcome.report) return 0;
  console.log("\n" + outcome.text);
  console.log(`Report: ${join(outcome.output, "report.json")}`);
  if (outcome.report.status !== "passed") return 1;
  if (values["fail-on-regression"] && outcome.comparison?.regressions.length) return 1;
  return 0;
}

if (import.meta.main) {
  // A dry run or help never touches the device, so it does not wait for the device lock.
  const offline = process.argv.some((arg) => arg === "--dry-run" || arg === "--help");
  const locked = offline ? undefined : await holdDeviceLock();
  process.exitCode = locked ?? (await main());
}
