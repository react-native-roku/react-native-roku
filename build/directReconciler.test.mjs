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
        __RNR_EXPERIMENT_DIRECT_COMMIT__: "true",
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
import { createElement, useCallback, useLayoutEffect, useState } from "react";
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
`;

async function runPressPriorityFixture(t, interrupt) {
  const directory = mkdtempSync(resolve(root, ".rnr-reconciler-fixture-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const entry = resolve(directory, "priority.ts");
  const executable = resolve(directory, "priority.mjs");
  writeFileSync(entry, pressPriorityFixture);
  writeFileSync(executable, await directReconcilerFrontend({ entry, timerScheduler: true }));
  const { exercise } = await import(pathToFileURL(executable));
  return exercise(() => new Promise((done) => setTimeout(done, 0)), interrupt);
}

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
