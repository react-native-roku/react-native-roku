import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";

test("the strict test SceneGraph schema matches the pinned SDK and native components", () => {
  const script = resolve(import.meta.dirname, "../scripts/generate-scene-schema.mjs");
  const result = spawnSync(process.execPath, [script, "--check"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});
