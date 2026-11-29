import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { assertClassicScript, scriptScopePlugin } from "./scriptScope.mjs";

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), "rnr-script-scope-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  return root;
}

const program = {
  "shared.mjs": `export let count = 0;
export class Counter { add() { return ++count; } }
export const label = (value) => "n=" + value;`,
  "entry.mjs": `import { Counter, label } from "./shared.mjs";
const counter = new Counter();
counter.add();
globalThis.result = label(counter.add()) + ":" + typeof import.meta;`,
};

const bundle = (root, options = {}) =>
  build({
    entryPoints: [join(root, "entry.mjs")],
    bundle: true,
    write: false,
    format: "iife",
    logLevel: "silent",
    ...options,
  });

test("emits an IIFE build as a classic script with global top-level bindings", async (t) => {
  const root = project(t, program);
  const wrapped = (await bundle(root)).outputFiles[0].text;
  const script = (await bundle(root, { plugins: [scriptScopePlugin()] })).outputFiles[0].text;
  assert.match(wrapped, /^\(\(\) => \{/m);
  assert.doesNotMatch(script, /^\(\(\) => \{/m);
  // Hermes copies enclosing-scope bindings on every lazy compile, but not
  // global ones; global lexical bindings would cost the same as the IIFE.
  assert.doesNotMatch(script, /^(?:let|const|class) /m);
  const before = runInNewContext(`${wrapped};({ result, counter: typeof counter })`);
  const after = runInNewContext(`${script};({ result, counter: typeof counter })`);
  assert.deepEqual({ ...before }, { result: "n=2:object", counter: "undefined" });
  assert.deepEqual({ ...after }, { result: "n=2:object", counter: "object" });
});

test("checks the written file when esbuild writes output itself", async (t) => {
  const root = project(t, program);
  const outfile = join(root, "out.js");
  await bundle(root, { write: true, outfile, plugins: [scriptScopePlugin()] });
  assert.doesNotMatch(readFileSync(outfile, "utf8"), /^\(\(\) => \{/m);
});

test("refuses output that a classic script cannot run", async (t) => {
  for (const [entry, reason] of [
    ["export const value = 1;", /Unexpected token 'export'/],
    ["await Promise.resolve(); globalThis.done = true;", /await is only valid/],
  ]) {
    const root = project(t, { "entry.mjs": entry });
    await assert.rejects(
      bundle(root, { plugins: [scriptScopePlugin()] }),
      (error) =>
        /must be a classic script for Roku OS/.test(error.message) && reason.test(error.message),
    );
  }
  assert.throws(() => assertClassicScript("import.meta.url"), /classic script/);
  assert.doesNotThrow(() => assertClassicScript("var a = 1; function b() {}"));
});

test("leaves CommonJS, ESM and named IIFE builds unchanged", async (t) => {
  const root = project(t, program);
  for (const options of [{ format: "cjs" }, { format: "esm" }, { globalName: "Program" }]) {
    const plain = (await bundle(root, options)).outputFiles[0].text;
    const plugged = (await bundle(root, { ...options, plugins: [scriptScopePlugin()] }))
      .outputFiles[0].text;
    assert.equal(plugged, plain, JSON.stringify(options));
  }
});
