// A disposable source review. Never edit an existing app or publish the archives.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import assert from "node:assert/strict";

assert.equal(process.argv.length, 2, "Usage: node scripts/adapter-preview/run.mjs");
assert.equal(execFileSync("pnpm", ["--version"], { encoding: "utf8" }).trim(), "11.23.0");
const cwd = realpathSync(mkdtempSync(resolve(tmpdir(), "roku-ports-")));
console.log("Review directory", cwd);
for (const [file, ...args] of [
  ["fetch.mjs"],
  ["prepare.mjs"],
  ["build.mjs"],
  ["verify.mjs"],
  ["verify.mjs", "--tv"],
]) {
  execFileSync(process.execPath, [resolve(import.meta.dirname, file), ...args], {
    cwd,
    stdio: "inherit",
    env: { ...process.env, NODE_PATH: "" },
  });
}
