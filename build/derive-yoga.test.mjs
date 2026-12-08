import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { packageRoot } from "./index.mjs";
import { deriveYoga, yogaDerived, yogaSource } from "../scripts/derive-yoga.mjs";

test("the inlined Yoga build is generated from the vendored one", () => {
  const { code, stats } = deriveYoga(readFileSync(resolve(packageRoot, yogaSource), "utf8"));
  assert.equal(
    code,
    readFileSync(resolve(packageRoot, yogaDerived), "utf8"),
    "Run node scripts/derive-yoga.mjs",
  );
  assert.equal(stats.nanTests, 4);
  assert.doesNotMatch(code, /\beval\(|new Function/);
});

test("deriving refuses a build of another shape", () => {
  assert.throws(() => deriveYoga("var u=new Float64Array(r);"), /changed shape/);
  assert.throws(() => deriveYoga("var $rnrI32;"), /already used/);
});
