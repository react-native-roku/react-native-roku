import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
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

test("Yoga edge lookups preserve compact values without reading the float view", () => {
  const original = readFileSync(resolve(packageRoot, yogaSource), "utf8");
  const memory = new Int32Array(16);
  const readers = (code) =>
    ["hb(a,b,c)", "ib(a,b,c,d)"].map((signature) => {
      const start = code.indexOf(`function ${signature}{var `);
      assert.ok(start >= 0);
      return code.slice(start, code.indexOf("function ", start + 9));
    });
  const load = (implementations) =>
    runInNewContext(implementations.join("\n") + "\n[hb,ib]", {
      J: memory,
      N: new Float32Array(memory.buffer),
      Q: Math.fround,
    });
  const originals = load(readers(original));
  const derived = readers(deriveYoga(original).code);
  assert.doesNotMatch(derived.join("\n"), /\bN\[/);
  const updated = load(derived);
  const words = [
    0x7fc00000, 0xffc00001, 0x7f80f0f0, 0x7f8f0f0f, 0x7faaaaaa, 0, 0x80000000, 0x7f800000,
    0xff800000, 0x3f800000,
  ];
  for (const leading of words)
    for (const physical of words)
      for (const axis of words)
        for (const all of words) {
          memory[4] = leading;
          memory[1] = physical;
          memory[6] = memory[7] = axis;
          memory[8] = all;
          assert.equal(updated[0](0, 1, 456), originals[0](0, 1, 456));
          assert.equal(updated[1](0, 4, 1, 456), originals[1](0, 4, 1, 456));
        }
});
