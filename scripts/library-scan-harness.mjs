// Entry of the library scan's render step. library-scan-build.mjs bundles this file
// with the installed react-native-roku's host test runtime (RecordingSceneGraph,
// NativeSystemState), and the scan runs the bundle in a restricted Node process:
//
//   node --permission --allow-fs-read=<consumer> harness.mjs --application=<application.mjs>
//
// It loads the generated frontend output of the scan app (the `application.mjs` the Roku
// build produced), mounts it on a RecordingSceneGraph exactly as the device host mounts it,
// waits for the first commit and prints one result line. It runs the library's JavaScript:
// nothing was installed with lifecycle scripts, and the process cannot write files, start
// processes or load native addons (Node's permission model).
import { RecordingSceneGraph } from "react-native-roku/testing";
import { NativeSystemState } from "react-native-roku/system";

const MARKER = "@@LIBRARY_SCAN_RENDER@@";
const argument = (name) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const application = argument("application");
const commitLimitMs = Number(argument("commit-ms") ?? 20_000);
const settleMs = Number(argument("settle-ms") ?? 250);

// Development degradation warnings are console.warn(code, message) from rnr's `degraded` and
// `warnOnce`, and only a development build emits them.
const degradation = /^(?:RNR|ROKU)_[A-Z0-9_]+$|^C\d{2}_[A-Z0-9_]+$/;
const warnings = new Map();
const consoleCounts = { log: 0, warn: 0, error: 0 };
const errors = [];
const rejections = [];
const keep = (error, kind) => {
  const stack = String(error?.stack ?? "");
  errors.push({
    kind,
    message: String(error?.message ?? error).slice(0, 400),
    // The first stack frame says where it threw.
    frame:
      stack
        .split("\n")
        .find((line) => /^\s+at /.test(line))
        ?.trim()
        .slice(0, 300) ?? null,
  });
};
for (const name of ["log", "info", "debug"])
  console[name] = () => {
    consoleCounts.log += 1;
  };
console.warn = (...values) => {
  consoleCounts.warn += 1;
  const code = String(values[0]);
  if (degradation.test(code)) {
    const message = values.slice(1).map(String).join(" ").slice(0, 300);
    warnings.set(`${code}\n${message}`, { code, message });
  }
};
console.error = () => {
  consoleCounts.error += 1;
};
process.on("uncaughtException", (error) => keep(error, "uncaught-exception"));
process.on("unhandledRejection", (reason) => rejections.push(String(reason?.message ?? reason)));

const started = Date.now();
const report = { status: "throws", nodes: 0, appText: false };
let scene;
try {
  if (!application) throw Error("no --application");
  scene = new RecordingSceneGraph();
  const { mountApplication } = await import(application);
  const mounted = mountApplication({
    scene,
    system: new NativeSystemState({ appState: "active" }),
    viewport: { width: 1280, height: 720 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 24, width: (value) => String(value).length * 10 }),
    },
    // No network: a library that fetches while loading gets a failed request, as offline.
    webTransport: async () => {
      throw new TypeError("network unavailable in the scan");
    },
    requestExit() {},
    onError(error, kind) {
      if (kind === "uncaught") keep(error, "render");
      else consoleCounts.caught = (consoleCounts.caught ?? 0) + 1;
    },
  });
  let timer;
  const committed = await Promise.race([
    mounted.whenCommitted().then(() => true),
    new Promise((done) => {
      timer = setTimeout(() => done(false), commitLimitMs);
    }),
  ]);
  clearTimeout(timer);
  // Effects, timers and the error screen run after the first commit.
  await new Promise((done) => setTimeout(done, settleMs));
  report.nodes = scene.nodes.size - 1;
  report.appText = [...scene.nodes.values()].some(
    (node) => typeof node.fields.text === "string" && node.fields.text.length > 0,
  );
  report.status = committed ? (errors.length ? "throws" : "ok") : "timeout";
  if (committed && !errors.length && report.nodes < 1) {
    keep(Error("the app committed no native node"), "empty");
    report.status = "throws";
  }
  try {
    await mounted.dispose();
  } catch {}
} catch (error) {
  keep(error, "mount");
  report.status = "throws";
}
report.error = errors[0] ?? null;
report.errors = errors.length;
report.warnings = [...warnings.values()].slice(0, 25);
report.warningCount = warnings.size;
report.console = consoleCounts;
report.rejections = rejections.length;
report.ms = Date.now() - started;
process.stdout.write(`\n${MARKER}${JSON.stringify(report)}\n`, () => process.exit(0));
