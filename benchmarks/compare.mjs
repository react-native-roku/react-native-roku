// node benchmarks/compare.mjs --candidate=RUNTIME.tgz --rollback=ROLLBACK.zip --out=NEW_DIR
//   [--control=RUNTIME.tgz] [--skip=gates,ab,startup,video] [--processor=trace_processor_shell]
//   [--startup-launches=6] [--startup-blocks=2]
//
// One qualification pass of a packed runtime on one Roku, in this order:
//   gates    the starter smoke test, image catalog, settings, saved settings across a
//            cold launch, typing a name through the keyboard dialog, the text-dense settings screen within its time budgets, the
//            adapter tour, the large apps' first screens, focus returning through a
//            stack of browsed screens and the 64-card deep route
//            (candidate only);
//   ab       focus timing of the candidate against the control: the 24-card shelf eight
//            times and the holdout FlatList four times, alternating C B B C;
//   startup  cold starts of both starters and of the 1,500-module large app, eager and
//            with React.lazy screens, which must reach host ready within their budgets
//            (benchmarks/startup.mjs);
//   video    HLS and MP4 playback (benchmarks/media).
// The navigation runs share one lab batch, so a fixture stays installed between its
// launches and the rollback ZIP is reinstalled once, at the end. A run that fails because
// the Roku stopped starting channels is retried once after a reboot; the retry is
// recorded. Writes summary.json and summary.md in NEW_DIR.
//
// Needs ROKU_HOST, ROKU_DEV_PASSWORD and ROKU_LEASE_DIR, and for ab a Perfetto trace
// processor (--processor or TRACE_PROCESSOR); see docs/standalone-testing.md.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { buildFixtures, mediaOrigin } from "./fixtures.mjs";
import { ensureHealthy, reboot } from "./navigation/deviceHealth.mjs";
import { assertRestingChannel, identify, leasePath } from "./navigation/lab.mjs";

const root = resolve(import.meta.dirname, "..");
const lab = join(root, "benchmarks/navigation/lab.mjs");

/** Per-move endpoints of a lab run, excluding the first move (as the climb scored them). */
export function scoreRun(dir) {
  const read = (name) => JSON.parse(readFileSync(join(dir, "journey", name), "utf8")).samples;
  let kind, values;
  if (existsSync(join(dir, "journey/device-summary.json"))) {
    kind = "warm";
    values = read("device-summary.json").map((sample) => sample.keyToSwapCompleteMs);
  } else if (existsSync(join(dir, "journey/holdout-timing.json"))) {
    kind = "holdout";
    values = read("holdout-timing.json").map((sample) => sample.keyToPostApplySwapMs);
  } else return { kind: undefined, n: 0 };
  const present = values.slice(1).filter((value) => typeof value === "number");
  const sorted = [...present].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
  return {
    kind,
    n: present.length,
    missing: values.length - 1 - present.length,
    median: sorted.length
      ? (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2
      : null,
    p95: sorted.length ? at(0.95) : null,
    worst: sorted.length ? sorted[sorted.length - 1] : null,
  };
}

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function run(program, args, log, env = {}) {
  return new Promise((resolvePromise) => {
    const stream = createWriteStream(log);
    const child = spawn(program, args, { cwd: root, env: { ...process.env, ...env } });
    child.stdout.pipe(stream, { end: false });
    child.stderr.pipe(stream, { end: false });
    child.once("close", (code) => stream.end(() => resolvePromise(code)));
    child.once("error", (error) => {
      stream.end(String(error));
      resolvePromise(1);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const candidate = option("candidate"),
    control = option("control"),
    rollback = option("rollback"),
    output = option("out");
  assert.ok(candidate && rollback && output, "Usage: see the header of benchmarks/compare.mjs");
  const skip = new Set((option("skip") ?? "").split(",").filter(Boolean));
  if (!control) skip.add("ab");
  const host = process.env.ROKU_HOST ?? process.env.ROKU_BENCHMARK_HOST;
  assert.ok(
    host && process.env.ROKU_DEV_PASSWORD && process.env.ROKU_LEASE_DIR,
    "Set ROKU_HOST, ROKU_DEV_PASSWORD and ROKU_LEASE_DIR",
  );
  const env = { ROKU_HOST: host, ROKU_BENCHMARK_HOST: host };
  const processor = option("processor") ?? process.env.TRACE_PROCESSOR;
  if (!skip.has("ab"))
    assert.ok(
      processor && existsSync(processor),
      "The ab step needs --processor or TRACE_PROCESSOR",
    );
  const out = resolve(output);
  mkdirSync(out, { recursive: false });
  mkdirSync(join(out, "runs"));
  const rollbackZip = resolve(rollback);
  assertRestingChannel(identify(rollbackZip));
  const summary = {
    candidate: resolve(candidate),
    control: control && resolve(control),
    host,
    started: new Date().toISOString(),
    steps: {},
  };
  // The Roku is checked before every device step. When it stops answering, the run waits
  // for it, then reports the remaining steps as skipped instead of failing each one.
  const ecp = (path, init) =>
    fetch(`http://${host}:8060${path}`, { ...init, signal: AbortSignal.timeout(5000) }).then(
      (response) => response.text(),
    );
  const deviceUp = async (patienceMs = 300000) => {
    const begin = Date.now();
    do {
      if (/<serial-number>/.test(await ecp("/query/device-info").catch(() => ""))) return true;
      await sleep(10000);
    } while (Date.now() - begin < patienceMs);
    return false;
  };
  let unreachable = false;
  const timed = async (name, work, { device = true } = {}) => {
    const begin = Date.now();
    if (device && (unreachable || !(await deviceUp()))) {
      unreachable = true;
      summary.steps[name] = {
        skipped: `The Roku at ${host} cannot start channels or stopped answering`,
      };
      console.log(`${name}: skipped, the Roku cannot start channels or stopped answering`);
      writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
      return;
    }
    try {
      summary.steps[name] = { ...(await work()), seconds: Math.round((Date.now() - begin) / 1000) };
    } catch (error) {
      summary.steps[name] = {
        error: error.message,
        seconds: Math.round((Date.now() - begin) / 1000),
      };
    }
    // A failed device step may have left the Roku unable to start channels; later steps
    // get a Roku that is known to work, or are skipped.
    const step = summary.steps[name];
    const failed =
      step.error ||
      step.passed === false ||
      (typeof step.code === "number" && step.code !== 0) ||
      step.runs?.some((run) => run.code !== 0) ||
      step.failed > 0;
    if (device && failed) {
      step.health = await ensureHealthy(host, console.log);
      if (!step.health.healthy) unreachable = true;
    }
    console.log(`${name}: ${JSON.stringify(step)}`);
    writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  };

  // Preflight: a lock left by a run whose restoration was not verified means the device
  // state is unknown; a running channel (an instant-resume rollback, say) is closed and
  // the device left to settle, so the first sideload never lands on it.
  const serial = /<serial-number>([^<]+)</.exec(
    await ecp("/query/device-info").catch(() => ""),
  )?.[1];
  assert.ok(serial, `The Roku at ${host} does not answer`);
  const lock = leasePath(process.env.ROKU_LEASE_DIR, serial);
  if (existsSync(lock)) {
    const owner = JSON.parse(readFileSync(lock, "utf8"));
    let alive = true;
    try {
      process.kill(owner.pid, 0);
    } catch {
      alive = false;
    }
    throw Error(
      alive
        ? `Another job holds the Roku's lease (pid ${owner.pid})`
        : `A run whose restoration was not verified left the Roku's lease (run ${owner.runId}). ` +
            `Check the device, then: node benchmarks/navigation/lab.mjs restore ${rollbackZip} NEW_OUT --recover-run=${owner.runId} --restore-dev`,
    );
  }
  // The rollback channel installed and closed, and proof that the Roku starts channels:
  // a frozen Roku still answers ECP and shows Home, so only a launch shows it can start one.
  const preflight = await run(
    "node",
    [lab, "restore", rollbackZip, join(out, "preflight-restore")],
    join(out, "preflight-restore.log"),
    env,
  );
  assert.equal(preflight, 0, "Could not install the rollback channel; see preflight-restore.log");
  summary.preflight = await ensureHealthy(host, console.log);
  assert.ok(
    summary.preflight.healthy,
    "The Roku cannot start channels even after a reboot; power-cycle it",
  );

  let fixtures, controlFixtures;
  await timed(
    "fixtures",
    async () => {
      const built = await buildFixtures(candidate, join(out, "candidate"));
      fixtures = built.output;
      const result = { candidate: { cached: built.hit, seconds: built.seconds } };
      if (control) {
        const controlBuilt = await buildFixtures(control, join(out, "control"), {
          only: ["shelf", "holdout", "hello-trace"],
        });
        controlFixtures = controlBuilt.output;
        result.control = { cached: controlBuilt.hit, seconds: controlBuilt.seconds };
      }
      return result;
    },
    { device: false },
  );
  if (!fixtures) throw Error("Fixtures could not be built; see summary.json");

  const retries = [];
  /** One lab run in the batch; retried once after a reboot when the Roku stopped starting channels. */
  const labRun = async (scenario, zip, name) => {
    const dir = join(out, "runs", name);
    mkdirSync(join(out, "runs"), { recursive: true });
    const base = [lab, scenario, "react", zip, rollbackZip, dir, "--batch"];
    const traced = ["warm", "holdout-timing", "deep-long", "catalog"].includes(scenario)
      ? ["--rk", join(root, "node_modules/.bin/rk"), "--processor", processor]
      : [];
    let code = await run("node", [...base, ...traced], dir + ".log", env);
    if (code !== 0 && /did not settle/.test(readFileSync(dir + ".log", "utf8"))) {
      retries.push(name);
      if (existsSync(dir)) renameSync(dir, dir + ".frozen");
      renameSync(dir + ".log", dir + ".frozen.log");
      code = await run("node", [...base, ...traced, "--reboot-before"], dir + ".log", env);
    }
    return { code, dir };
  };

  if (!skip.has("gates"))
    await timed("gates", async () => {
      const results = {};
      const smoke = join(out, "runs", "smoke");
      mkdirSync(join(out, "runs"), { recursive: true });
      const smokeCode = await run(
        "node",
        [
          join(root, "scripts/device-smoke.mjs"),
          `--zip=${join(fixtures, "hello/dist/roku-app.zip")}`,
          `--output=${smoke}`,
          "--keys=Down,Select,Select",
          "--expect-text=Pressed 2 times",
          `--rollback=${rollbackZip}`,
        ],
        smoke + ".log",
        env,
      );
      results.smoke = smokeCode === 0;
      for (const [name, scenario, fixture] of [
        ["images", "images", "images"],
        ["settings", "settings", "settings"],
        ["storage", "settings-storage", "settings"],
        ["typing", "settings-typing", "settings"],
        ["dense", "dense", "dense"],
        ["adapters", "adapters", "adapters"],
        ["large", "large", "large"],
        ["large-lazy", "large", "large-lazy"],
        ["stack", "stack", "stack"],
      ]) {
        const { code } = await labRun(
          scenario,
          join(fixtures, fixture, "fixture.zip"),
          // Gates can share a scenario (large and large-lazy), so runs are named by gate.
          "gate-" + name,
        );
        results[name] = code === 0;
      }
      return { passed: Object.values(results).every(Boolean), results };
    });

  if (!skip.has("startup"))
    await timed("startup", async () => {
      const apps = [
        `candidate=${join(fixtures, "hello-trace/dist/roku-app.zip")}`,
        `large=${join(fixtures, "large/fixture.zip")}`,
        `large-lazy=${join(fixtures, "large-lazy/fixture.zip")}`,
      ];
      if (controlFixtures)
        apps.unshift(`control=${join(controlFixtures, "hello-trace/dist/roku-app.zip")}`);
      const dir = join(out, "startup");
      const code = await run(
        "node",
        [
          join(root, "benchmarks/startup.mjs"),
          dir,
          option("startup-launches") ?? "6",
          ...apps,
          `--blocks=${option("startup-blocks") ?? "2"}`,
          // 4.3 and 3.8 s on the Ultra on 2026-11-29; a quarter more fails.
          "--budget=large:5500",
          "--budget=large-lazy:4800",
        ],
        dir + ".log",
        env,
      );
      const read = (name) =>
        existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), "utf8")) : undefined;
      const result = read("summary.json");
      return result ? { ...result, budgets: read("budgets.json") ?? null, code } : { code };
    });

  if (!skip.has("video"))
    await timed("video", async () => {
      const media = join(root, ".local/media-fixture");
      if (!existsSync(join(media, "hls/index.m3u8")))
        assert.equal(
          await run(
            "sh",
            [join(root, "benchmarks/media/generate.sh"), media],
            join(out, "media.log"),
          ),
          0,
          "Media generation failed",
        );
      const server = spawn("node", [join(root, "benchmarks/media/serve.mjs"), `--dir=${media}`], {
        cwd: root,
        stdio: "ignore",
      });
      try {
        let reachable = false;
        for (let attempt = 0; attempt < 20 && !reachable; attempt++) {
          await sleep(500);
          reachable = await fetch(mediaOrigin() + "/hls/index.m3u8")
            .then((response) => response.ok)
            .catch(() => false);
        }
        assert.ok(reachable, `The media server is not reachable at ${mediaOrigin()}`);
        const dir = join(out, "video");
        const code = await run(
          "node",
          [
            join(root, "benchmarks/media/video-journey.mjs"),
            join(fixtures, "video/fixture.zip"),
            dir,
            "--console",
          ],
          dir + ".log",
          env,
        );
        const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
        return { code, ...report.summary, failedSteps: report.summary?.failedSteps };
      } finally {
        server.kill();
      }
    });

  // Traced steps last. Perfetto tracing stays enabled for the channel until the Roku
  // reboots, and with nothing reading the trace the seventh launch never runs Main, so
  // every untraced launch comes first and a reboot clears tracing at the end.
  if (!skip.has("ab"))
    await timed("ab", async () => {
      // The cold starts and video installed their own channels; the lab batch starts
      // from the rollback.
      const restored = await run(
        "node",
        [lab, "restore", rollbackZip, join(out, "runs", "restore-before-traced")],
        join(out, "runs", "restore-before-traced.log"),
        env,
      );
      if (restored !== 0) throw Error("Could not reinstall the rollback before the traced steps");
      // The deep route is a gate, but it traces its launches, so it runs here.
      const deep = await labRun(
        "deep-long",
        join(fixtures, "catalog", "fixture.zip"),
        "gate-deep-long",
      );
      let deepLong = false;
      if (deep.code === 0) {
        const result = JSON.parse(
          readFileSync(join(deep.dir, "journey/direction-score.json"), "utf8"),
        ).results;
        deepLong =
          result.detail?.title === "Mountain route 64" &&
          result.back?.name === "catalog-card-63" &&
          result.back?.offset === 2520;
      }
      const runs = [];
      let index = 0;
      for (const [scenario, kind, order] of [
        ["warm", "shelf", "CBBCCBBC"],
        ["holdout-timing", "holdout", "CBBC"],
      ])
        for (const who of order) {
          const zip = join(who === "C" ? fixtures : controlFixtures, kind, "react.zip");
          const name = `ab-${String(++index).padStart(2, "0")}-${kind}-${who === "C" ? "candidate" : "control"}`;
          const { code, dir } = await labRun(scenario, zip, name);
          runs.push({ ...(code === 0 ? scoreRun(dir) : {}), name, kind, who, code });
        }
      const compare = (kind) => {
        const pick = (who) =>
          runs.filter(
            (run) =>
              run.kind === kind &&
              run.who === who &&
              run.median !== null &&
              run.median !== undefined,
          );
        const c = pick("C"),
          b = pick("B");
        if (!c.length || !b.length) return { missing: true };
        return {
          candidateMedian: mean(c.map((run) => run.median)),
          controlMedian: mean(b.map((run) => run.median)),
          candidateP95: mean(c.map((run) => run.p95)),
          controlP95: mean(b.map((run) => run.p95)),
        };
      };
      return { deepLong, shelf: compare("shelf"), holdout: compare("holdout"), runs };
    });

  if (!skip.has("ab")) await timed("clear-tracing", async () => ({ rebooted: await reboot(host) }));

  await timed("restore", async () => ({
    code: await run(
      "node",
      [lab, "restore", rollbackZip, join(out, "runs", "restore")],
      join(out, "runs", "restore.log"),
      env,
    ),
  }));
  summary.retries = retries;
  summary.finished = new Date().toISOString();
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  writeFileSync(join(out, "summary.md"), markdown(summary));
  console.log(markdown(summary));
}

export function markdown(summary) {
  const ms = (value) => (typeof value === "number" ? value.toFixed(1) + " ms" : "–");
  const lines = [`# Qualification of ${summary.candidate}`, ""];
  const { gates, ab, startup, video, fixtures } = summary.steps;
  if (fixtures)
    lines.push(
      `Fixtures: ${fixtures.seconds} s${fixtures.candidate?.cached ? " (cached)" : ""}.`,
      "",
    );
  if (gates)
    lines.push(
      `Gates: ${gates.passed ? "pass" : "FAIL"} (${Object.entries(gates.results ?? {})
        .map(([name, ok]) => `${name} ${ok ? "pass" : "FAIL"}`)
        .join(", ")}), ${gates.seconds} s.`,
      "",
    );
  if (ab && "deepLong" in ab) lines.push(`Deep route: ${ab.deepLong ? "pass" : "FAIL"}.`, "");
  if (ab?.shelf)
    lines.push(
      "| A/B | candidate median | control median | candidate p95 | control p95 |",
      "| --- | ---: | ---: | ---: | ---: |",
      ...["shelf", "holdout"].map((kind) => {
        const row = ab[kind];
        return `| ${kind} | ${ms(row?.candidateMedian)} | ${ms(row?.controlMedian)} | ${ms(row?.candidateP95)} | ${ms(row?.controlP95)} |`;
      }),
      "",
    );
  if (startup && !startup.code)
    lines.push(
      "| Cold start | AppLaunchComplete | Main to host ready | launches (frozen) |",
      "| --- | ---: | ---: | ---: |",
      ...Object.entries(startup)
        .filter(([key]) => !["seconds", "budgets", "code"].includes(key))
        .map(
          ([label, row]) =>
            `| ${label} | ${ms(row.launchCompleteMs)} | ${ms(row.mainToReadyMs)} | ${row.launches} (${row.frozen}) |`,
        ),
      "",
    );
  if (startup?.budgets)
    lines.push(
      `Startup budgets: ${Object.entries(startup.budgets)
        .map(
          ([label, row]) =>
            `${label} ${ms(row.mainToReadyMs)} of ${row.budgetMs} ms ${row.passed ? "pass" : "FAIL"}`,
        )
        .join(", ")}.`,
      "",
    );
  if (video) lines.push(`Video: ${video.line ?? video.error ?? "no report"}.`, "");
  if (summary.retries?.length)
    lines.push(`Retried after a reboot: ${summary.retries.join(", ")}.`, "");
  return lines.join("\n") + "\n";
}

if (import.meta.main) await main();
