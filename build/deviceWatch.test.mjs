import test from "node:test";
import assert from "node:assert/strict";
import { watchRokuRun, watchedPath } from "./deviceWatch.mjs";
import { parseRunArguments } from "./deviceRun.mjs";
import { RokuUserError } from "./errors.mjs";

const tick = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("only app files trigger a run", () => {
  assert.equal(watchedPath("src/App.tsx"), true);
  assert.equal(watchedPath("roku.config.json"), true);
  for (const path of [
    "node_modules/react/index.js",
    ".roku/src/generated/entry.ts",
    "dist/roku-app.zip",
    ".git/index",
    "npm-debug.log",
    "src/App.tsx~",
    "",
  ])
    assert.equal(watchedPath(path), false, path);
});

test("runs once, then again after a burst of changes, queueing changes made during a run", async () => {
  const runs = [],
    output = [];
  let emit, finishRun;
  const controller = new AbortController();
  const watching = watchRokuRun(["--device", "10.0.0.2"], {
    root: "/app",
    debounceMs: 20,
    signal: controller.signal,
    stdout: { write: (text) => output.push(text) },
    watch: (_root, listener) => {
      emit = listener;
      return { close() {} };
    },
    run: async (args) => {
      runs.push(args);
      if (runs.length === 2) await new Promise((resolve) => (finishRun = resolve));
      if (runs.length === 3) throw new RokuUserError("Build failed: src/App.tsx(3,1) syntax error");
    },
  });
  await tick(5);
  assert.equal(runs.length, 1);
  emit("change", "src/App.tsx");
  emit("change", "node_modules/x.js");
  emit("change", "src/App.tsx");
  emit("rename", "src/Card.tsx");
  await tick(40);
  assert.equal(runs.length, 2);
  // A change while the second run is installing waits for it to finish.
  emit("change", "src/App.tsx");
  await tick(40);
  assert.equal(runs.length, 2);
  finishRun();
  await tick(40);
  assert.equal(runs.length, 3);
  assert.deepEqual(runs[0], ["--device", "10.0.0.2"]);
  // A failed run is reported and watching continues.
  emit("change", "src/App.tsx");
  await tick(40);
  assert.equal(runs.length, 4);
  controller.abort();
  await watching;
  const text = output.join("");
  assert.match(text, /Watching for changes/);
  assert.match(text, /Changed src\/App\.tsx, src\/Card\.tsx; running again\./);
  assert.match(text, /Error: Build failed: src\/App\.tsx\(3,1\) syntax error/);
});

test("--watch cannot stream logs or skip the build", () => {
  assert.equal(parseRunArguments(["--watch"]).watch, true);
  assert.throws(() => parseRunArguments(["--watch", "--logs"]), /cannot be combined/);
  assert.throws(() => parseRunArguments(["--watch", "--no-build"]), /drop --no-build/);
});
