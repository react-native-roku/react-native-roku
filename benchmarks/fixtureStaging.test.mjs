import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { stage } from "./navigation/holdout/prepare.mjs";

// The holdout fixture runs the shelf's prepare.mjs from a scratch copy, so every
// module that script imports must be staged beside it.
test("the staged holdout build has every module its scripts import", (t) => {
  const root = mkdtempSync(join(tmpdir(), "rnr-holdout-stage-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  stage(root);
  const scripts = readdirSync(root).filter((name) => name.endsWith(".mjs"));
  assert.ok(scripts.includes("prepare.mjs"));
  for (const script of scripts)
    for (const [, specifier] of readFileSync(join(root, script), "utf8").matchAll(
      /^import [^"']*["'](\.{1,2}\/[^"']+)["']/gm,
    ))
      assert.ok(
        existsSync(resolve(dirname(join(root, script)), specifier)),
        `${script} imports ${specifier}`,
      );
});
