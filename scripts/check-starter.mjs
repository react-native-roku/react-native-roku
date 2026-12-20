// Exercise the CLI outside this checkout, including all the steps a new app takes.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const target = process.argv[2];
const archive = target?.endsWith(".tgz") ? resolve(target) : undefined;
assert.ok(
  archive || ["rn-0.88", "next"].includes(target),
  "Supply rn-0.88, next or a package .tgz",
);
const dir = mkdtempSync(join(tmpdir(), "roku-first-run-"));
const app = join(dir, "demo");
const read = (path) => JSON.parse(readFileSync(join(app, path), "utf8"));
const run = (program, args, cwd = app) =>
  execFileSync(program, args, { cwd, stdio: "inherit", timeout: 240000 });

async function preview() {
  const source = join(app, read("roku.config.json").entry);
  const original = readFileSync(source, "utf8");
  let log = "";
  const child = spawn("pnpm", ["dev"], {
    cwd: app,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.pipe(process.stderr);
  child.stdout.on("data", (data) => {
    log += data;
  });
  const ready = async (previous) => {
    for (let turn = 0; turn < 240; turn++) {
      await wait(250);
      assert.equal(child.exitCode, null, log);
      const origin = /http:\/\/127\.0\.0\.1:\d+/.exec(log)?.[0];
      if (!origin) continue;
      const response = await fetch(origin + "/__roku/status", {
        signal: AbortSignal.timeout(5000),
      });
      assert.ok(response.ok);
      const status = await response.json();
      assert.notEqual(status.state, "error", JSON.stringify(status.error));
      if (status.state === "ready" && status.generation > previous) {
        assert.match(
          await (await fetch(origin, { signal: AbortSignal.timeout(5000) })).text(),
          /<html/i,
        );
        return status;
      }
    }
    throw Error("Preview did not rebuild. " + log.slice(-1000));
  };
  try {
    const before = await ready(0);
    writeFileSync(source, original + "\n// Test a source edit.\n");
    const after = await ready(before.generation);
    assert.ok(before.sessionId && before.sessionId === after.sessionId);
    assert.equal(after.metrics.failures, 0);
    console.log("Preview ready and rebuilt", before.generation, after.generation);
  } finally {
    if (child.pid && child.exitCode === null) {
      const stopped = new Promise((done) => child.once("exit", done));
      process.kill(-child.pid, "SIGTERM");
      await Promise.race([stopped, wait(5000, undefined, { ref: false })]);
      if (child.exitCode === null && !child.signalCode) process.kill(-child.pid, "SIGKILL");
    }
    writeFileSync(source, original);
  }
}

try {
  if (archive) {
    run("tar", ["-xzf", archive], dir);
    run(
      process.execPath,
      ["package/bin/react-native-roku.mjs", "init", "demo", "--package=file:" + archive],
      dir,
    );
  } else {
    run("npx", ["--yes", "react-native-roku@" + target, "init", "demo"], dir);
  }
  if (archive) assert.equal(read("roku.config.json").entry, "src/Catalog.tsx");
  run("pnpm", ["install"]);
  const installed = read("node_modules/react-native-roku/package.json").version;
  if (!archive) assert.equal(read("package.json").dependencies["react-native-roku"], installed);
  console.log(target, installed, read("roku.config.json").entry);
  run("pnpm", ["run", "doctor"]);
  run("pnpm", ["typecheck"]);
  run("pnpm", ["exec", "react-native-roku", "audit", "--strict"]);
  await preview();
  run("pnpm", ["build"]);
  run("unzip", ["-tq", "dist/roku-app.zip"]);
  if (archive) {
    for (const [option, file] of [
      ["stream", "Stream"],
      ["settings", "Settings"],
    ]) {
      run(
        process.execPath,
        ["package/bin/react-native-roku.mjs", "init", option, "--template=" + option],
        dir,
      );
      const config = read("../" + option + "/roku.config.json");
      assert.equal(config.entry, "src/" + file + ".tsx");
      writeFileSync(join(app, "roku.config.json"), JSON.stringify(config));
      rmSync(join(app, "dist/roku-app.zip"));
      run("pnpm", ["build"]);
      run("unzip", ["-tq", "dist/roku-app.zip"]);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
