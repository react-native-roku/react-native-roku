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
import process from "node:process";
import { webcrypto } from "node:crypto";

const scenario =
  typeof createNorthStarScenario === "undefined"
    ? undefined
    : createNorthStarScenario(
        __NORTH_STAR_CONFIG__,
        __NORTH_STAR_JOURNEYS__,
        typeof candidateKeyHandlerClaimsFocus === "undefined"
          ? undefined
          : candidateKeyHandlerClaimsFocus,
      );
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
  console[name] = (...values) => {
    scenario?.log(...values);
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

// Ports a Roku host has and the host test runtime does not. Without them a library that
// draws vector graphics (react-native-svg, qrcode-svg) or keeps a synchronous store (mmkv)
// fails on the missing port instead of on its own code. These are in-memory fakes in the
// shape the device host offers (see DeviceServices and TextRasterProvider); they keep no
// file and open nothing, so the permission sandbox is unchanged.
function fakeRasterLease(key, width, height) {
  let released = false;
  return {
    image: {
      uri: `pkg:/scan/raster-${encodeURIComponent(key).slice(0, 80)}.png`,
      width,
      height,
      inset: 0,
    },
    release() {
      released = true;
      return released;
    },
  };
}
const fakeTextRaster = {
  async acquire({ layout, width, height }) {
    return fakeRasterLease(`text:${layout?.lines?.join("\n") ?? ""}`, width, height);
  },
  async acquireInline({ runs, width, height }) {
    return fakeRasterLease(`inline:${runs.map((run) => run.text).join("")}`, width, height);
  },
  // The device draws the pixels into a bounded bitmap; running the callback here makes the
  // library's own rasteriser run, so a bug in it still shows.
  async acquirePixels({ key, width, height, pixels }) {
    const data = typeof pixels === "function" ? pixels() : pixels;
    if (!(data instanceof Uint8Array)) throw new TypeError("pixels must be a Uint8Array");
    if (data.length < width * height * 4)
      throw new RangeError("pixels are smaller than width * height * 4");
    return fakeRasterLease(key, width, height);
  },
  dispose() {},
};
const sections = scenario?.storage ?? new Map();
const section = (name) => {
  let values = sections.get(name);
  if (!values) sections.set(name, (values = new Map()));
  return values;
};
const fakeServices = {
  storage: {
    async read(name, key) {
      return section(name).get(key) ?? null;
    },
    async write(name, key, value) {
      if (value === null) section(name).delete(key);
      else section(name).set(key, value);
    },
    sync: {
      keys: (name) => [...section(name).keys()],
      read: (name, key) => section(name).get(key) ?? null,
      async write(name, key, value) {
        if (value === null) section(name).delete(key);
        else section(name).set(key, value);
      },
    },
  },
  randomUUID: () => webcrypto.randomUUID(),
  randomBytes: (length) => webcrypto.getRandomValues(new Uint8Array(length)),
};

const started = Date.now();
const report = { status: "throws", nodes: 0, appText: false };
const probe =
  typeof __LIBRARY_PROBE__ === "undefined"
    ? null
    : { name: __LIBRARY_PROBE__, stage: "import", steps: [] };
if (probe) globalThis.__rokuLibraryProbe = probe;
let scene;
try {
  if (!application) throw Error("no --application");
  scene = scenario?.scene ?? new RecordingSceneGraph();
  // The isolated process starts with the device's global surface before loading any app code.
  if (typeof __ROKU_HOST_ABSENT_GLOBALS__ !== "undefined") {
    // Node lazily initializes its HTTP globals using Buffer. Initialize the host
    // bindings while it is present, then hide it before the application starts.
    void globalThis.Request;
    hideApplicationGlobals(globalThis, __ROKU_HOST_ABSENT_GLOBALS__);
  }
  const { mountApplication } = await import(application);
  const mounted = mountApplication({
    scene,
    system: new NativeSystemState({ appState: "active" }),
    viewport: { width: 1280, height: 720 },
    textRaster:
      typeof createTimedTextRaster === "undefined"
        ? fakeTextRaster
        : createTimedTextRaster(__NORTH_STAR_CONFIG__.deviceTiming.rasterLatencyMs),
    services: fakeServices,
    text: {
      prepare() {},
      ...(scenario ? { fontAsset: scenario.fontAsset } : {}),
      metrics: () => ({ lineHeight: 24, width: (value) => String(value).length * 10 }),
    },
    // No network: a library that fetches while loading gets a failed request, as offline.
    webTransport: async () => {
      throw new TypeError("network unavailable in the scan");
    },
    requestExit() {},
    ...scenario?.options,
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
  if (committed) report.firstCommitMs = Date.now() - started;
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
    if (scenario && report.status === "ok") report.journeys = await scenario.run(mounted);
  } catch (error) {
    keep(error, "journey");
    report.status = "throws";
  }
  if (errors.length && report.status === "ok") report.status = "throws";
  if (probe && report.status === "ok") {
    const operation = (report.operation = { status: "failed" });
    try {
      let deadline;
      try {
        await Promise.race([
          runLibraryOperation(probe, scene, mounted, fakeServices, sections),
          new Promise((_, reject) => {
            deadline = setTimeout(() => reject(Error("Operation timed out")), 5000);
          }),
        ]);
      } finally {
        clearTimeout(deadline);
      }
      operation.status = "passed";
    } catch (error) {
      operation.message = String(error?.message ?? error);
    }
    operation.stage = probe.stage;
    operation.steps = probe.steps;
  }
  try {
    await mounted.dispose();
    if (probe) {
      await new Promise((done) => setTimeout(done, 0));
      if (scene.nodes.size !== 1 || scene.listenerCount || probe.ref?.current)
        throw Error("Host resources remained after disposal");
      if (errors.length || rejections.length) throw Error(rejections[0] ?? errors[0].message);
      if (report.operation) report.operation.cleanup = "passed";
    }
  } catch (error) {
    if (probe && report.operation) {
      report.operation.cleanup = "failed";
      if (report.operation.status === "passed")
        Object.assign(report.operation, {
          status: "failed",
          stage: "dispose",
          message: String(error?.message ?? error),
        });
    }
  }
} catch (error) {
  keep(error, "mount");
  report.status = "throws";
}
if (probe && !report.operation)
  report.operation = {
    status: "blocked",
    stage: probe.stage,
    message: errors[0]?.message ?? report.status,
  };
report.error = errors[0] ?? null;
report.errors = errors.length;
report.warnings = [...warnings.values()].slice(0, 25);
report.warningCount = warnings.size;
report.console = consoleCounts;
report.rejections = rejections.length;
report.ms = Date.now() - started;
process.stdout.write(`\n${MARKER}${JSON.stringify(report)}\n`, () => process.exit(0));
