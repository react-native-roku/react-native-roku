import assert from "node:assert/strict";

// Port calls and cache reservations are the same boundaries used in the
// host performance proxy and the single-Down navigation investigation.
export const tolerances = Object.freeze({
  commits: 0,
  layoutEntries: 0,
  nativeFieldWrites: 0,
  rasterRequests: 0,
  bitmapDraws: 0,
  rgbaBytes: 0,
  focusTableRebuilds: 0,
});

export const standaloneTolerances = Object.freeze({
  ...tolerances,
  jsFunctionCalls: 0,
  firstJsFunctionCalls: 0,
  nativeRasterFontInterfaceChecks: 0,
  nativeDrawReplyCalls: 0,
});

const { layoutEntries: _plannedLayoutEntries, ...sharedTolerances } = standaloneTolerances;
export const engineTolerances = Object.freeze({
  ...sharedTolerances,
  nodeVisits: 0,
  yogaCalculations: 0,
  textMeasures: 0,
  nativeNodeCreates: 0,
});

export const journeyTolerances = Object.freeze({
  ...engineTolerances,
  preparationsStarted: 0,
  preparationsDiscarded: 0,
  focusWaitMs: 0,
});

export function createCounters(limits = tolerances) {
  let current;
  let activity = 0;
  let countedVisits = 0;
  const extended = limits === engineTolerances || limits === journeyTolerances;
  const steps = {};
  const add = (counter, quantity = 1) => {
    if (!current) return;
    assert.ok(Number.isSafeInteger(quantity) && quantity >= 0, counter);
    assert.ok(Object.hasOwn(current, counter), `Unknown host counter ${counter}`);
    current[counter] += quantity;
    activity += quantity;
  };
  return {
    steps,
    add,
    recordCommit(nodeVisits = 0, yogaCalculations = 0, textMeasures = 0) {
      if (!current) return;
      add("nodeVisits", nodeVisits);
      add("yogaCalculations", yogaCalculations);
      add("textMeasures", textMeasures);
      add("commits");
      current.nodeVisitsPerCommit.push(current.nodeVisits - countedVisits);
      countedVisits = current.nodeVisits;
    },
    get activity() {
      return activity;
    },
    async step(name, work) {
      assert.ok(!current && !Object.hasOwn(steps, name), `Duplicate or overlapping step ${name}`);
      current = Object.fromEntries(Object.keys(limits).map((key) => [key, 0]));
      if (extended) {
        current.nodeVisitsPerCommit = [];
        countedVisits = 0;
      }
      try {
        const result = await work();
        steps[name] = current;
        return result;
      } finally {
        current = undefined;
      }
    },
    scene(scene) {
      const set = scene.set.bind(scene);
      scene.set = (...args) => {
        set(...args);
        add("nativeFieldWrites");
      };
      if (extended) {
        const create = scene.create.bind(scene);
        scene.create = (...args) => {
          const ref = create(...args);
          add("nativeNodeCreates");
          return ref;
        };
      }
      return scene;
    },
    raster(cache) {
      const acquire = cache.acquireImage;
      assert.equal(typeof acquire, "function", "Host raster cache acquisition hook");
      assert.ok(cache.entries instanceof Map, "Host raster cache reservation map");
      cache.acquireImage = function (key, bytes, ...args) {
        add("rasterRequests");
        if (!this.entries.has(key)) {
          add("bitmapDraws");
          add("rgbaBytes", bytes);
        }
        return acquire.call(this, key, bytes, ...args);
      };
      return cache;
    },
  };
}

// Load-time probes for values the SceneGraph port cannot see. Match both
// TypeScript source and the unminified Metro program from Player's host build.
// Require exactly one of each hook so a renderer refactor fails visibly.
export const rendererProbes = {
  commits: [/(?:^|\n)\s*afterCommit\(tree\)\s*\{/, '"commits"'],
  layoutEntries: [
    /\b(?:const|let|var) solved\s*=\s*layout\.solve\(\);/,
    '"layoutEntries", solved.entries.length',
  ],
  focusTableRebuilds: [
    /\bfunction focusTableAround\([^)]*\)(?:\s*:\s*Map<string, FocusTableEntry>)?\s*\{/,
    '"focusTableRebuilds"',
  ],
};

export function instrumentRenderer(source, names, installed) {
  for (const name of names) {
    const [pattern, args] = rendererProbes[name];
    const matches = [...source.matchAll(new RegExp(pattern, "g"))];
    if (!matches.length) continue;
    assert.equal(matches.length, 1, `Ambiguous host counter probe: ${name}`);
    assert.ok(!installed.has(name), `Duplicate host counter probe: ${name}`);
    installed.add(name);
    source = source.replace(
      pattern,
      (match) => `${match}\n globalThis.__RNR_HOST_COUNTERS__.add(${args});`,
    );
  }
  return source;
}

export function assertRendererProbes(installed) {
  assert.deepEqual(
    [...installed].sort(),
    Object.keys(rendererProbes).sort(),
    "Missing host counter probe",
  );
}
