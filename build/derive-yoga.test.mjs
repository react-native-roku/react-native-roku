import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { packageRoot } from "./index.mjs";
import { deriveYoga, yogaDerived, yogaSource } from "../scripts/derive-yoga.mjs";
import loadYoga from "../src/layout/yogaAssembly.inlined.mjs";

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
      // The flattened module keeps the bindings under these names and each function
      // copies the ones it reads often when called (scripts/yogaFlatten.mjs).
      $J: memory,
      $N: new Float32Array(memory.buffer),
      $Q: Math.fround,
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

test("Yoga leaves an unbounded size alone without decoding compact bounds", () => {
  const lib = loadYoga();
  const config = lib.Config.create();
  const node = lib.Node.createWithConfig(config);
  const pointer = lib.HEAP32[node.L.N >> 2];
  const code = deriveYoga(readFileSync(resolve(packageRoot, yogaSource), "utf8")).code;
  const start = code.indexOf("function Wa(a,b,c,d){");
  const implementation = code.slice(start, code.indexOf("function ", start + 9));
  const scratch = new ArrayBuffer(16);
  let floatReads = 0;
  const floats = new Proxy(new Float32Array(lib.HEAP32.buffer), {
    get(view, key) {
      floatReads++;
      return view[key];
    },
  });
  const words = new Int32Array(scratch);
  const scratchFloats = new Float32Array(scratch);
  // The function reads these by their own names, or copies them from the module-level
  // bindings named `$` plus the name, and the scratch views by the names scripts/
  // yogaFlatten.mjs gives them.
  const bound = runInNewContext(implementation + "\nWa", {
    J: lib.HEAP32,
    N: floats,
    Q: Math.fround,
    Z: NaN,
    $rnrF32: scratchFloats,
    $rnrI32: words,
    $J: lib.HEAP32,
    $N: floats,
    $Q: Math.fround,
    $Z: NaN,
    $F: scratchFloats,
    $I: words,
    $$F: scratchFloats,
    $$I: words,
  });
  try {
    for (const direction of [0, 1, 2, 3])
      for (const size of [NaN, -0, 0, 128.5, Infinity])
        assert.equal(bound(pointer, direction, size, 200), size);
    assert.equal(floatReads, 0);
    node.setMinWidth(30);
    node.setMaxWidth(40);
    assert.equal(bound(pointer, 2, 20, 200), 30);
    assert.equal(bound(pointer, 3, 70, 200), 40);
    assert.ok(floatReads > 0);
  } finally {
    lib.Node.destroy(node);
    lib.Config.destroy(config);
  }
});

test("Yoga skips unset constraints and still resolves explicit maxima and margin units", () => {
  // Run the actual generated measure helpers. Count the work they call, so a
  // reintroduced decode fails even if it still produces the right rectangle.
  const calls = { margin: 0, unpack: 0 };
  const code = readFileSync(resolve(packageRoot, yogaDerived), "utf8")
    .replace("export default function loadYoga", "function loadYoga")
    .replace("function Qa(a,b,c){", "function Qa(a,b,c){calls.margin++;")
    .replace("function Ta(a,b,c){", "function Ta(a,b,c){calls.margin++;")
    .replace("function fc(a,b){", "function fc(a,b){calls.unpack++;");
  const { lib, constrain, leading, trailing } = runInNewContext(
    code + "\n({lib:loadYoga(),constrain:qb,leading:ob,trailing:nb})",
    { calls },
  );
  const config = lib.Config.create();
  const node = lib.Node.createWithConfig(config);
  const words = lib.HEAP32;
  const floats = new Float32Array(words.buffer);
  const pointer = words[node.L.N >> 2];
  const result = lib._malloc(8);
  const at = result >> 2;
  try {
    const limit = (mode, size) => {
      words[at] = mode;
      floats[at + 1] = size;
      calls.margin = 0;
      constrain(pointer, 2, 160, 160, result, result + 4);
      return [words[at], floats[at + 1], calls.margin];
    };
    const margin = (reader) => {
      calls.unpack = 0;
      reader(result, pointer, 2);
      return [floats[at], words[at + 1], calls.unpack];
    };
    assert.deepEqual(limit(0, NaN), [0, NaN, 0]);
    assert.deepEqual(limit(2, 256), [2, 256, 0]);
    assert.deepEqual(margin(leading), [NaN, 0, 0]);
    assert.deepEqual(margin(trailing), [NaN, 0, 0]);
    node.setMargin(0, 4);
    node.setMargin(2, 8);
    node.setMaxWidth(64);
    assert.deepEqual(limit(2, 256), [2, 76, 2]);
    node.setMaxWidthPercent(50);
    assert.deepEqual(limit(0, NaN), [2, 92, 2]);
    node.setMaxWidth(NaN);
    assert.deepEqual(limit(1, 256), [1, 256, 0]);
    node.setMargin(0, 0);
    node.setMarginPercent(2, 0);
    assert.deepEqual(margin(leading), [0, 1, 1]);
    assert.deepEqual(margin(trailing), [0, 2, 1]);
    node.setMarginAuto(0);
    assert.deepEqual(margin(leading), [NaN, 3, 1]);
    node.setMargin(0, NaN);
    assert.deepEqual(margin(leading), [NaN, 0, 0]);
  } finally {
    lib._free(result);
    lib.Node.destroy(node);
    lib.Config.destroy(config);
  }
});
