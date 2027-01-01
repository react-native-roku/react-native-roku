import assert from "node:assert/strict";
import test from "node:test";
import { startJsCalls } from "./perf-counters/js-calls.mjs";
import { describeNativeRasterCosts } from "./perf-counters/native-raster.mjs";
import { createPayloadMeter } from "./perf-counters/payload-bytes.mjs";
import {
  assertRendererProbes,
  createCounters,
  engineTolerances,
  instrumentRenderer,
  journeyTolerances,
  standaloneTolerances,
  tolerances,
} from "./perf-counters/counters.mjs";
import {
  compareJourneyCaps,
  compareReports,
  directGateCounters,
  engineSchema,
  journeyCapsFromReport,
  journeySchema,
  printComparison,
  schema,
  standaloneSchema,
} from "./perf-counters/report.mjs";
import { createReplyGate, referenceJourneyPhases } from "./perf-counters/reference-journeys.mjs";

const row = (overrides = {}) => ({
  ...Object.fromEntries(Object.keys(tolerances).map((name) => [name, 0])),
  ...overrides,
});
const report = (move) => ({
  schema,
  workloads: { title: { startup: row({ commits: 1 }), "focus-move": row(move) } },
});

test("the gate allows less work and rejects new work from a zero baseline", () => {
  const base = report({ layoutEntries: 0, rasterRequests: 12 });
  const candidate = report({ layoutEntries: 1250, rasterRequests: 0 });
  assert.deepEqual(compareReports(base, candidate), [
    {
      workload: "title",
      step: "focus-move",
      counter: "layoutEntries",
      from: 0,
      to: 1250,
      regression: true,
    },
    {
      workload: "title",
      step: "focus-move",
      counter: "rasterRequests",
      from: 12,
      to: 0,
      regression: false,
    },
  ]);
});

test("the gate rejects missing phases or malformed counts", () => {
  const incomplete = report({});
  delete incomplete.workloads.title["focus-move"];
  assert.throws(() => compareReports(report({}), incomplete), /steps changed/);
  assert.throws(() => compareReports(report({}), report({ rgbaBytes: NaN })), /invalid rgbaBytes/);
});

test("standalone reports require the added counters and keep app reports comparable", () => {
  const v1 = report({});
  const v2 = structuredClone(v1);
  v2.schema = standaloneSchema;
  const extra = Object.keys(standaloneTolerances).filter(
    (name) => !Object.hasOwn(tolerances, name),
  );
  for (const counters of Object.values(v2.workloads.title))
    for (const name of extra) counters[name] = 0;
  assert.deepEqual(compareReports(v1, v1), []);
  assert.throws(() => compareReports(v1, v2), /same schema/);
  const candidate = structuredClone(v2);
  candidate.workloads.title.startup.nativeRasterFontInterfaceChecks = 3;
  assert.deepEqual(compareReports(v2, candidate), [
    {
      workload: "title",
      step: "startup",
      counter: "nativeRasterFontInterfaceChecks",
      from: 0,
      to: 3,
      regression: true,
    },
  ]);
  delete candidate.workloads.title.startup.nativeDrawReplyCalls;
  assert.throws(() => compareReports(v2, candidate), /counter names/);
});

test("reservation counts distinguish cache hits from new bitmaps", async () => {
  const counters = createCounters();
  const cache = counters.raster({
    entries: new Map(),
    acquireImage(key, size) {
      this.entries.set(key, size);
    },
  });
  const port = counters.scene({ set() {} });
  await counters.step("startup", () => {
    port.set();
    cache.acquireImage("title", 64);
    cache.acquireImage("title", 64);
  });
  await counters.step("warm-open", () => cache.acquireImage("title", 64));
  assert.deepEqual(counters.steps, {
    startup: row({ nativeFieldWrites: 1, rasterRequests: 2, bitmapDraws: 1, rgbaBytes: 64 }),
    "warm-open": row({ rasterRequests: 1 }),
  });
});

test("reports UTF-8 payloads by step and counts a prepared focus write once", async () => {
  const meter = createPayloadMeter();
  const writes = [];
  const scene = {
    root: {},
    create() {
      const node = {};
      node.self = node;
      return node;
    },
    set(_ref, _field, value) {
      writes.push(value);
    },
    publishFocusTable() {
      this.set(this.root, "color", "a native-router write");
    },
  };
  const port = meter.scene(scene);
  const packet = '{"focus":"É"}';
  await meter.step("row", () => {
    const ref = port.create("label");
    port.set(scene.root, "text", "é");
    port.set(scene.root, "object", { label: "雪", target: ref });
    port.set(scene.root, "node", ref);
    port.set(scene.root, "opacity", 1);
    port.publishFocusTable(packet);
  });
  port.set(scene.root, "text", "outside the measured step");
  await meter.step("back", () => port.set(scene.root, "translation", [0, 1]));
  assert.deepEqual(meter.steps, {
    row: { focusTableBytes: 14, nativeStringBytes: 2, nativeStructuredBytes: 29 },
    back: { focusTableBytes: 0, nativeStringBytes: 0, nativeStructuredBytes: 5 },
  });
  assert.ok(writes.includes("a native-router write"));
});

test("instrumentation fails closed if probe sites move or duplicate", () => {
  const installed = new Set();
  const source = "function focusTableAround(root) { return root; }";
  assert.throws(() => assertRendererProbes(installed), /Missing host counter probe/);
  assert.match(
    instrumentRenderer(source, ["focusTableRebuilds"], installed),
    /add\("focusTableRebuilds"\)/,
  );
  assertRendererProbes(installed);
  assert.throws(
    () => instrumentRenderer(source, ["focusTableRebuilds"], installed),
    /Duplicate host counter probe/,
  );
});

test("late replies cross a commit boundary and stable screens get their final reply", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const gate = createReplyGate();
  const font = gate.wait("font");
  t.mock.timers.tick(100);
  assert.equal(gate.pending, 1);
  gate.commit();
  const bitmap = gate.wait("bitmap");
  assert.equal(gate.pending, 2);
  t.mock.timers.tick(1);
  assert.equal(await font, "font");
  assert.equal(gate.pending, 1);
  t.mock.timers.tick(999);
  assert.equal(await bitmap, "bitmap");
  assert.equal(gate.pending, 0);
});

test("a fixed reply delay ignores intervening commits and cleanup releases waiters", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const gate = createReplyGate(25);
  const bitmap = gate.wait("bitmap");
  gate.commit();
  t.mock.timers.tick(24);
  assert.equal(gate.pending, 1);
  t.mock.timers.tick(1);
  assert.equal(await bitmap, "bitmap");
  const font = gate.wait("font");
  gate.close();
  assert.equal(await font, "font");
  assert.equal(gate.pending, 0);
});

test("native raster counts family validation and live reply calls from source", () => {
  const originalWorker = `
function prepareTextRun(spec as object) as object
    families = registry.getFamilies()
    if families.count() <> 1 then return invalid
    return registry.getFont(families[0], 16, false, false)
end function
`;
  const originalBridge = `
sub onReply()
    m.top.reply = m.task.reply
end sub
`;
  const worker =
    originalWorker.replace(
      "    if families.count()",
      `    if GetInterface(families, "ifArray") = invalid or GetInterface(families, "ifArrayGet") = invalid then return invalid
    if not isString(families[0]) then return invalid
    if families.count()`,
    ) +
    `
function isString(value as dynamic) as boolean
    ' GetInterface(value, "comment") does no work.
    return GetInterface(value, "ifString") <> invalid
end function
`;
  const bridge = `
sub onReply(event as object)
    if not current(event) then return
    m.top.reply = event.getData()
end sub

function current(event as object) as boolean
    source = event.getRoSGNode()
    return m.task.isSameNode(source)
end function
`;
  assert.deepEqual(describeNativeRasterCosts(originalWorker, originalBridge), {
    interfacesPerRun: 0,
    eventCallsPerReply: 0,
  });
  assert.deepEqual(describeNativeRasterCosts(worker, bridge), {
    interfacesPerRun: 3,
    eventCallsPerReply: 3,
  });
});

test("JavaScript call counters report actual entries and only count first calls once", async () => {
  const url = "data:text/javascript,export function first(){};export function second(){};";
  const coverage = await startJsCalls(url);
  try {
    const { first, second } = await import(url);
    await coverage.take();
    first();
    first();
    assert.deepEqual(await coverage.take(), { jsFunctionCalls: 2, firstJsFunctionCalls: 1 });
    first();
    second();
    assert.deepEqual(await coverage.take(), { jsFunctionCalls: 2, firstJsFunctionCalls: 1 });
  } finally {
    coverage.close();
  }
});

test("extended counters record visits for each issued commit and count native creates", async () => {
  const counters = createCounters(engineTolerances);
  const port = counters.scene({ set() {}, create: () => "native-node" });
  await counters.step("startup", () => {
    assert.equal(port.create(), "native-node");
    port.set();
    counters.add("nodeVisits", 2);
    counters.recordCommit();
    counters.recordCommit(3, 1, 2);
  });
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(counters.steps.startup).filter(
        ([, value]) => typeof value !== "number" || value !== 0,
      ),
    ),
    {
      commits: 2,
      nativeFieldWrites: 1,
      nodeVisits: 5,
      yogaCalculations: 1,
      textMeasures: 2,
      nativeNodeCreates: 1,
      nodeVisitsPerCommit: [2, 3],
    },
  );
  const result = { schema: engineSchema, engine: "direct", workloads: { title: counters.steps } };
  assert.deepEqual(compareReports(result, result), []);
  const wrong = structuredClone(result);
  wrong.workloads.title.startup.nodeVisitsPerCommit = [5];
  assert.throws(() => compareReports(result, wrong), /invalid nodeVisitsPerCommit/);
});

const expectedDirectCounters = [
  "jsFunctionCalls",
  "nodeVisits",
  "nativeFieldWrites",
  "nativeNodeCreates",
  "yogaCalculations",
  "firstJsFunctionCalls",
];

test("every direct standalone bound rejects a one-count increase", async (t) => {
  t.mock.method(console, "log", () => {});
  const counters = createCounters(engineTolerances);
  await counters.step("startup", () => {
    counters.recordCommit(3);
    counters.add("jsFunctionCalls", 10);
  });
  const base = { schema: engineSchema, engine: "direct", workloads: { title: counters.steps } };
  const candidate = structuredClone(base);
  const counts = candidate.workloads.title.startup;
  counts.rasterRequests = 10;
  assert.equal(printComparison(base, candidate, directGateCounters), true);
  for (const counter of expectedDirectCounters) {
    counts[counter]++;
    assert.equal(printComparison(base, candidate, directGateCounters), false, counter);
    counts[counter]--;
  }
});

test("fixed journey phases end at the next key or first detail timer", () => {
  const phases = referenceJourneyPhases(
    {
      setup: [{ key: "Right" }, { key: "Left" }, { key: "Select" }],
      steps: [
        { key: "Select", label: "open-1" },
        { wait: 1_500, label: "data-waves-1" },
        { key: "Back", label: "back-1" },
      ],
    },
    150,
  );
  const [startup, home, open, data, back] = phases;
  assert.equal(startup.endMs, home.keys[0].atMs);
  assert.equal(home.endMs, open.keys[0].atMs);
  assert.equal(open.endMs, open.keys[0].atMs + 150);
  assert.deepEqual(data.keys, []);
  assert.equal(data.endMs, back.keys[0].atMs);
  assert.equal(back.endMs, back.keys[0].atMs + 35);
});

test("every direct journey counter keeps an independent phase and total cap", async () => {
  const counters = createCounters(journeyTolerances);
  for (const phase of ["startup", "move"]) {
    await counters.step(phase, () => {
      counters.add("jsFunctionCalls", 5);
      counters.recordCommit(2);
    });
  }
  const report = {
    schema: journeySchema,
    engine: "direct",
    replyDelayMs: "next-commit",
    phaseEndsMs: { reference: { startup: 10, move: 20 } },
    workloads: { reference: counters.steps },
  };
  const caps = journeyCapsFromReport(report);
  const failures = () =>
    compareJourneyCaps(caps, report)
      .filter((row) => row.regression)
      .map(({ step, counter }) => [step, counter]);
  for (const counter of expectedDirectCounters) {
    report.workloads.reference.move[counter]++;
    assert.deepEqual(failures(), [
      ["move", counter],
      ["total", counter],
    ]);
    caps.phases.reference.move[counter]++;
    assert.deepEqual(failures(), [["total", counter]]);
    caps.phases.reference.move[counter]--;
    report.workloads.reference.move[counter]--;
  }
  delete caps.phases.reference.move.nativeFieldWrites;
  assert.throws(() => compareJourneyCaps(caps, report), /reference\/move caps/);
  const changedClock = { ...report, phaseEndsMs: { reference: { startup: 15, move: 20 } } };
  assert.throws(() => compareJourneyCaps(caps, changedClock), /phase deadlines changed/);
});
