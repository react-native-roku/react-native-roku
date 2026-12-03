import assert from "node:assert/strict";
import test from "node:test";
import {
  assertRendererProbes,
  createCounters,
  instrumentRenderer,
  tolerances,
} from "./perf-counters/counters.mjs";
import { compareReports, schema } from "./perf-counters/report.mjs";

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

test("instrumentation fails closed if probe sites move or duplicate", () => {
  const installed = new Set();
  assert.match(
    instrumentRenderer("var solved = layout.solve();", ["layoutEntries"], installed),
    /solved\.entries\.length/,
  );
  assert.throws(() => assertRendererProbes(installed), /Missing host counter probe/);
  assert.throws(
    () => instrumentRenderer("const solved = layout.solve();", ["layoutEntries"], installed),
    /Duplicate host counter probe/,
  );
});
