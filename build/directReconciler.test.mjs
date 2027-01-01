import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { transformSync } from "@babel/core";
import { rokuPlugin } from "./esbuild.mjs";
import { buildRokuReactModules } from "./frontend.mjs";

const root = resolve(import.meta.dirname, "..");

async function directReconcilerFrontend({
  inlineRequires = false,
  plugins = [],
  entry,
  timerScheduler = false,
} = {}) {
  const result = await buildRokuReactModules(
    {
      absWorkingDir: root,
      entryPoints: [entry ?? resolve(root, "src/direct/reconciler.ts")],
      outfile: "application.mjs",
      bundle: true,
      format: "esm",
      platform: "neutral",
      target: "es2021",
      write: false,
      logLevel: "silent",
      define: {
        "process.env.NODE_ENV": '"production"',
        __DEV__: "false",
        __RNR_PERF_TRACE__: "false",
        ...(timerScheduler && { setImmediate: "undefined", MessageChannel: "undefined" }),
      },
      plugins: [...plugins, rokuPlugin({ root })],
    },
    { partition: false, inlineRequires },
  );
  return result.outputFiles[0].text;
}

function assertReconcilerScope(source) {
  const scopes = new Map();
  transformSync(source, {
    babelrc: false,
    configFile: false,
    code: false,
    plugins: [
      () => ({
        visitor: {
          FunctionDeclaration(path) {
            const name = path.node.id?.name;
            if (!["createFiber", "beginWork", "commitRoot"].includes(name)) return;
            let count = 0;
            for (
              let scope = path.scope.parent;
              scope && !scope.path.isProgram();
              scope = scope.parent
            )
              if (scope.path.isFunction()) count += Object.keys(scope.bindings).length;
            scopes.set(name, count);
          },
        },
      }),
    ],
  });
  assert.equal(scopes.size, 3);
  for (const [name, count] of scopes) assert.ok(count <= 150, `${name} encloses ${count} bindings`);
  assert.doesNotMatch(
    source,
    /exports\d*\.(?:attemptContinuousHydration|createHydrationContainer) =/,
  );
}

test("the Direct production frontend avoids the React reconciler's large enclosing scope", async () => {
  assertReconcilerScope(await directReconcilerFrontend());
});

test("first-use linking keeps the Direct reconciler outside its original factory scope", async () => {
  assertReconcilerScope(await directReconcilerFrontend({ inlineRequires: true }));
});

test("an alternate React reconciler resolution keeps the consumer's factory", async (t) => {
  const directory = mkdtempSync(resolve(tmpdir(), "rnr-other-reconciler-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = resolve(directory, "reconciler.mjs");
  writeFileSync(file, 'export default () => ({ factory: "test custom reconciler" });');
  const source = await directReconcilerFrontend({
    plugins: [
      {
        name: "test-reconciler-override",
        setup(builder) {
          builder.onResolve({ filter: /^react-reconciler$/ }, () => ({ path: file }));
        },
      },
    ],
  });
  assert.match(source, /test custom reconciler/);
  assert.doesNotMatch(source, /initializeDirectReconciler/);
});

const pressPriorityFixture = `
import { createElement, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { installNativeAnimationFrames } from "../src/services/nativeTimers.ts";
import { createNativeRoot } from "../src/direct/index.ts";
import { NativeInput } from "../src/react-native/NativeInput.ts";
import { Pressable, View } from "../src/react-native/primitives.ts";
import { RecordingSceneGraph } from "../src/testing/RecordingSceneGraph.ts";

export async function exercise(nextTurn, interrupt) {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) },
  });
  const commits = [];
  const count = 40;
  let putRows, opened;
  let rowsRendered = 0;
  const pressOpen = () => {
    input.dispatch({ key: "select", phase: "down" });
    return releaseOpen();
  };
  const releaseOpen = () => {
    input.dispatch({ key: "select", phase: "up" });
    return { commits: commits.slice(), detail: found("detail-action"), rowsRendered };
  };
  const found = (id) => [...scene.nodes.values()].some(({ fields }) => fields.id === id);
  function LateRow({ number }) {
    rowsRendered++;
    if (interrupt) {
      if (rowsRendered === 1) opened = nextTurn().then(pressOpen);
      const deadline = performance.now() + 1;
      while (performance.now() < deadline) {}
    }
    return createElement(View, { nativeID: "late-row:" + number, style: { height: 10 } });
  }
  function LateRows() {
    useLayoutEffect(() => { commits.push("rows"); }, []);
    return Array.from({ length: count }, (_, number) =>
      createElement(LateRow, { number, key: number }));
  }
  function Detail({ close }) {
    useLayoutEffect(() => {
      commits.push("detail");
      return input.addBackHandler(() => {
        close();
        return true;
      });
    }, [close]);
    return createElement(Pressable, {
      nativeID: "detail-action",
      hasTVPreferredFocus: true,
      onPress() {},
    });
  }
  function App() {
    const [hasRows, setRows] = useState(false);
    const [detail, setDetail] = useState(false);
    const close = useCallback(() => setDetail(false), []);
    putRows = setRows;
    return createElement(View, {},
      createElement(View, { style: { display: detail ? "none" : "flex" } },
        createElement(Pressable, { nativeID: "home-action", onPress: () => setDetail(true) }),
        hasRows ? createElement(LateRows) : null,
      ),
      detail ? createElement(Detail, { close }) : null,
    );
  }
  try {
    root.render(createElement(App));
    await root.whenCommitted();
    input.observeFocus("home-action", true);
    await root.whenCommitted();
    if (!interrupt) input.dispatch({ key: "select", phase: "down" });
    putRows(true);
    if (interrupt)
      for (let turn = 0; turn < 100 && !opened; turn++) await nextTurn();
    const synchronous = interrupt ? await opened : releaseOpen();
    for (let turn = 0; turn < 100 && !commits.includes("rows"); turn++) await nextTurn();
    const settled = commits.slice();
    input.dispatch({ key: "back", phase: "down" });
    input.dispatch({ key: "back", phase: "up" });
    await root.whenCommitted();
    return {
      synchronous, settled, count,
      revealed: Array.from({ length: count }, (_, number) => found("late-row:" + number)),
      detailClosed: !found("detail-action"),
    };
  } finally {
    root.unmount();
    input.dispose();
  }
}

export async function foreground(nextTurn, { paintBeforeData = false, secondResponseQueued = false, timers } = {}) {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 8 }) },
  });
  const events = [];
  let paintShell, firstWave, secondWave, nextWave;
  if(timers) installNativeAnimationFrames();
  function queueSecond(turn = nextTurn()) {
    nextWave = turn.then(() => {
      events.push("second-wave");
      secondWave(true);
    });
  }
  function Card({ index }) {
    if (index === 0 && !nextWave) queueSecond();
    const deadline = performance.now() + 1;
    while (performance.now() < deadline) {}
    return createElement(Pressable, { nativeID: "first:" + index, onPress() {} });
  }
  function FirstRow() {
    useLayoutEffect(() => { events.push("first-row"); }, []);
    return Array.from({ length: 40 }, (_, index) => createElement(Card, { index, key: index }));
  }
  function SecondRow() {
    useLayoutEffect(() => { events.push("second-row"); }, []);
    return createElement(Pressable, { nativeID: "second:0", onPress() {} });
  }
  function App() {
    const [picked, setPicked] = useState(false);
    const [paint, setPaint] = useState(false);
    const [first, setFirst] = useState(false);
    const [second, setSecond] = useState(false);
    useEffect(() => {
      if (!picked || !timers) return;
      new Promise(resolve=>setTimeout(resolve, 110)).then(()=>firstWave(true));
      queueSecond(new Promise(resolve=>setTimeout(resolve, 220)));
    }, [picked]);
    paintShell = setPaint;
    firstWave = setFirst;
    secondWave = setSecond;
    useLayoutEffect(() => { if (paint) events.push("shell-paint"); }, [paint]);
    return picked
      ? createElement(View, {},
        createElement(Pressable, { nativeID: "navigation", style: { opacity: paint ? 0.75 : 1 }, onPress() {} }),
        first ? createElement(FirstRow) : null,
        second ? createElement(SecondRow) : null,
      )
      : createElement(Pressable, { nativeID: "profile", onPress: () => setPicked(true) });
  }
  try {
    root.render(createElement(App));
    await root.whenCommitted();
    input.observeFocus("profile", true);
    await root.whenCommitted();
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "up" });
    await root.whenCommitted();
    if (paintBeforeData) {
      paintShell(true);
      for (let turn = 0; turn < 40 && !events.includes("shell-paint"); turn++) await nextTurn();
    }
    if(timers) {
      if(timers.length !== 2) throw Error("Expected both timer callbacks");
      for(const callback of timers) callback();
    } else firstWave(true);
    if (secondResponseQueued) queueSecond(Promise.resolve());
    for (let turn = 0; turn < 100 && !events.includes("second-row"); turn++) await nextTurn();
    return events;
  } finally {
    root.unmount();
    input.dispose();
  }
}
`;

async function loadPressPriorityFixture(t) {
  const directory = mkdtempSync(resolve(root, ".rnr-reconciler-fixture-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const entry = resolve(directory, "priority.ts");
  const executable = resolve(directory, "priority.mjs");
  writeFileSync(entry, pressPriorityFixture);
  writeFileSync(executable, await directReconcilerFrontend({ entry, timerScheduler: true }));
  return import(pathToFileURL(executable));
}

const nextTurn = () => new Promise((done) => setTimeout(done, 0));

async function runPressPriorityFixture(t, interrupt) {
  const { exercise } = await loadPressPriorityFixture(t);
  return exercise(nextTurn, interrupt);
}

test("a newly presented foreground commits its first data before a later timer joins it", async (t) => {
  const { foreground } = await loadPressPriorityFixture(t);
  assert.deepEqual(await foreground(nextTurn), ["first-row", "second-wave", "second-row"]);
});

test("foreground paint can commit before the first visible data is ready", async (t) => {
  const { foreground } = await loadPressPriorityFixture(t);
  assert.deepEqual(await foreground(nextTurn, { paintBeforeData: true }), [
    "shell-paint",
    "first-row",
    "second-wave",
    "second-row",
  ]);
});

test("ready foreground data commits before the next data callback", async (t) => {
  const { foreground } = await loadPressPriorityFixture(t);
  assert.deepEqual(await foreground(nextTurn, { secondResponseQueued: true }), [
    "first-row",
    "second-wave",
    "second-row",
  ]);
});

test("an input commits its detail before pending default rows", async (t) => {
  const result = await runPressPriorityFixture(t, false);
  assert.deepEqual(result.synchronous, { commits: ["detail"], detail: true, rowsRendered: 0 });
  assert.deepEqual(result.settled, ["detail", "rows"]);
  assert.equal(result.detailClosed, true);
  assert.deepEqual(result.revealed, Array(result.count).fill(true));
});

test("a default render yields to a key before all late rows render", async (t) => {
  const result = await runPressPriorityFixture(t, true);
  assert.ok(result.synchronous, "the scheduler ran the key callback");
  assert.deepEqual(result.synchronous.commits, ["detail"]);
  assert.equal(result.synchronous.detail, true);
  assert.ok(result.synchronous.rowsRendered > 0);
  assert.ok(result.synchronous.rowsRendered < result.count);
  assert.deepEqual(result.settled, ["detail", "rows"]);
  assert.equal(result.detailClosed, true);
  assert.deepEqual(result.revealed, Array(result.count).fill(true));
});

test("foreground responses delivered together by the SDK still commit in separate waves", async (t) => {
  const { foreground } = await loadPressPriorityFixture(t);
  const timers = [];
  const native = globalThis.setTimeout;
  for (const name of [
    "setTimeout",
    "clearTimeout",
    "clearInterval",
    "requestIdleCallback",
    "cancelIdleCallback",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ]) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  globalThis.setTimeout = (callback, ms, ...args) => {
    if (ms === 110 || ms === 220) return timers.push(() => callback(...args));
    return native(callback, ms, ...args);
  };
  assert.deepEqual(await foreground(nextTurn, { timers }), [
    "first-row",
    "second-wave",
    "second-row",
  ]);
});
