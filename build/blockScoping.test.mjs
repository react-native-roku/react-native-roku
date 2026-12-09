import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { lowerBlockScoping } from "./blockScoping.mjs";
import { rokuSdkBuildArguments } from "./project.mjs";
import { createBuildCache } from "./buildCache.mjs";

const require = createRequire(import.meta.url);
const babel = require("@babel/core");

function declarationKinds(code) {
  const kinds = new Set();
  babel.traverse(
    babel.parseSync(code, { sourceType: "script", configFile: false, babelrc: false }),
    {
      VariableDeclaration(path) {
        kinds.add(path.node.kind);
      },
    },
  );
  return kinds;
}

// The two shapes Roku's Hermes gets wrong and the SDK's own lowering misses: a loop that is
// the unbraced body of an `if` (esbuild's minified CommonJS interop) and same-named
// bindings in sibling blocks (minified identifier reuse).
const source = `var exportsOf = (to, from) => {
  if (from && typeof from == "object")
    for (let key of Object.keys(from)) Object.defineProperty(to, key, { get: () => from[key], enumerable: true });
  return to;
};
function measure(u, spacing) {
  if (spacing) { const P = u; u = { width: (t) => P.width(t) + spacing }; }
  { const P = u; u = { width: (t) => P.width(t) * 2 }; }
  return u;
}
globalThis.result = [
  Object.keys(exportsOf({}, { createContext: 1, version: "19.2.8" })).map((k) => k).join(","),
  exportsOf({}, { createContext: "c", version: "v" }).createContext,
  measure({ width: (t) => t.length }, 1).width("abc"),
].join("|");
`;

test("lowering leaves no let or const and keeps per-binding behaviour", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-block-scoping-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, "index.js"), source);
  assert.deepEqual(lowerBlockScoping(directory, { compact: true }), ["index.js"]);
  const lowered = readFileSync(join(directory, "index.js"), "utf8");
  assert.deepEqual([...declarationKinds(lowered)], ["var"]);
  // Each iteration's getter and each block's P keep their own value.
  new Function(lowered)();
  assert.equal(globalThis.result, "createContext,version|c|8");
  assert.ok(!/\n {2}/.test(lowered), "compact output drops indentation");
});

test("unresolved application requires throw while the SDK debugger probe stays quiet", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-optional-require-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const bundle = join(directory, "index.js");
  writeFileSync(
    bundle,
    `;(function(){
if(typeof WebAssembly==='undefined'){globalThis.WebAssembly={};}
if(typeof require==='undefined'){globalThis.require=function(){return {};};}
}());
globalThis.debuggerProbe = require("module");
try {
  globalThis.icon = require("optional-icon").default;
} catch {
  globalThis.icon = "placeholder";
}
`,
  );
  lowerBlockScoping(directory, { compact: true });
  const code = readFileSync(bundle, "utf8");
  const device = {};
  runInNewContext(code, device);
  assert.equal(device.icon, "placeholder");
  assert.equal(device.debuggerProbe, undefined);

  const configured = { require: () => ({ default: "configured icon" }) };
  runInNewContext(code, configured);
  assert.equal(configured.icon, "configured icon");
});

test("lowering composes the bundle's source map back to the original sources", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-block-scoping-map-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const { build } = await import("esbuild");
  writeFileSync(
    join(directory, "app.ts"),
    `export function f(x: number[]) {\n  const out: Array<() => number> = [];\n  for (const v of x) out.push(() => v);\n  return out;\n}\nconsole.log(f([1, 2]).map((g) => g()));\n`,
  );
  await build({
    entryPoints: [join(directory, "app.ts")],
    bundle: true,
    format: "iife",
    minify: true,
    sourcemap: true,
    outfile: join(directory, "out", "index.js"),
    logLevel: "silent",
  });
  lowerBlockScoping(join(directory, "out"), { compact: true });
  const lowered = readFileSync(join(directory, "out", "index.js"), "utf8");
  assert.match(lowered, /\/\/# sourceMappingURL=index\.js\.map$/);
  const map = JSON.parse(readFileSync(join(directory, "out", "index.js.map"), "utf8"));
  assert.ok(
    map.sources.some((name) => name.endsWith("app.ts")),
    map.sources.join(","),
  );
  const traceRequire = createRequire(require.resolve("@babel/core"));
  const { TraceMap, originalPositionFor } = traceRequire("@jridgewell/trace-mapping");
  const tracer = new TraceMap(map);
  const index = lowered.indexOf("push(");
  assert.ok(index > 0);
  const original = originalPositionFor(tracer, { line: 1, column: index });
  assert.ok(original.source?.endsWith("app.ts"), JSON.stringify(original));
  assert.equal(original.line, 3);
});

test("development keeps readable output; production minifies before lowering", () => {
  assert.deepEqual(rokuSdkBuildArguments("development"), ["build", "--debug", "--local"]);
  assert.deepEqual(rokuSdkBuildArguments(), ["build", "--debug", "--minify", "--local"]);
  assert.deepEqual(rokuSdkBuildArguments("production"), rokuSdkBuildArguments());
  assert.throws(() => rokuSdkBuildArguments("release"), /production or development/);
});

test("first-use bundling can read live exports without building their generated namespace", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-inline-exports-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const bundle = join(directory, "index.js");
  const source = `
var define = Object.defineProperty, names = Object.getOwnPropertyNames,
  describe = Object.getOwnPropertyDescriptor, has = Object.prototype.hasOwnProperty;
var initialize = (factory, result, error) => function () {
  if (error) throw error[0];
  try { return factory && (result = (0, factory[names(factory)[0]])(factory = 0)), result; }
  catch (caught) { throw error = [caught], caught; }
};
var exportsOf = (destination, getters) => {
  for (var name in getters) define(destination, name, {get:getters[name], enumerable:true});
};
var copy = (destination, source, except, descriptor) => {
  if (source && typeof source === "object" || typeof source === "function") {
    var add = name => {
      if (!has.call(destination, name) && name !== except)
        define(destination, name, {get:() => source[name],
          enumerable:!(descriptor = describe(source, name)) || descriptor.enumerable});
    };
    for (var name of names(source)) add(name);
  }
  return destination;
};
var asRequire = source => copy(define({}, "__esModule", {value:true}), source);
var current, recursive, started = 0;
var loopNamespace = {};
exportsOf(loopNamespace, {e0:() => current});
var initLoop = initialize({"roku-inline-require:aaaaaaaaaaaaaaaaaaaa"() {
  started++;
  current = "during";
  recursive = readLoop();
  current = "done";
}});
function readLoop() { return (initLoop(), asRequire(loopNamespace)).e0; }
var failedValue, failures = 0, failure = {};
var failingNamespace = {};
exportsOf(failingNamespace, {e0:() => failedValue});
var initFailure = initialize({"roku-inline-require:bbbbbbbbbbbbbbbbbbbb"() { failures++; throw failure; }});
function readFailure() {
  try { return (initFailure(), asRequire(failingNamespace)).e0; }
  catch (error) { return error === failure; }
}
var outside = "outside";
var shadowedNamespace = {};
exportsOf(shadowedNamespace, {e0:() => outside});
var initShadowed = initialize({"roku-inline-require:cccccccccccccccccccc"() {}});
function readShadowed() {
  var outside = "inside";
  return (initShadowed(), asRequire(shadowedNamespace)).e0 + ":" + outside;
}
var escapingNamespace = {};
exportsOf(escapingNamespace, {e0:() => outside});
var initEscaping = initialize({"roku-inline-require:dddddddddddddddddddd"() {}});
function readEscaped() {
  const namespace = (initEscaping(), asRequire(escapingNamespace));
  return namespace.e0;
}
var before = started + failures, first = readLoop();
current = "updated";
globalThis.result = [before, first, recursive, readLoop(), started, readFailure(), readFailure(),
  failures, readShadowed(), readEscaped()].join("|");
`;
  const run = (compactFirstUse) => {
    writeFileSync(bundle, source);
    lowerBlockScoping(directory, { compact: true, compactFirstUse });
    const output = readFileSync(bundle, "utf8");
    const device = {};
    runInNewContext(output, device);
    assert.equal(device.result, "0|done|during|updated|1|true|true|1|outside:inside|outside");
    return output;
  };
  assert.match(run(false), /loopNamespace/);
  const compact = run(true);
  assert.doesNotMatch(compact, /loopNamespace|failingNamespace/);
  assert.match(compact, /shadowedNamespace/);
  assert.match(compact, /escapingNamespace/);
});

test("a single-module first-use facade can reuse its cached ESM initializer", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-first-use-initializer-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const bundle = join(directory, "index.js");
  const source = `
var keys = Object.getOwnPropertyNames;
var init = (factory, value, failure) => function run() {
  if (failure) throw failure[0];
  try { return factory && (value = (0, factory[keys(factory)[0]])(factory = 0)), value; }
  catch (error) { throw failure = [error], error; }
};
var environment;
var define = init({"<define:process.env>"() { environment = { NODE_ENV: "production" }; }});
var error = {}, attempts = 0;
var start = init({"src/start.ts"() {
  define();
  attempts++;
  facade();
  throw error;
}});
var calledBeforeDeclaration;
try { facade(); } catch (caught) { calledBeforeDeclaration = caught instanceof TypeError; }
var facade = init({"roku-inline-require:aaaaaaaaaaaaaaaaaaaa"() { define(); start(); }});
var read = init({"src/read.ts"() { define(); return 47; }});
var escape = init({"roku-inline-require:bbbbbbbbbbbbbbbbbbbb"() { define(); read(); }});
var shadow = init({"roku-inline-require:cccccccccccccccccccc"() { define(); read(); }});
function readShadow() { var read = () => { throw error; }; shadow(); }
function capture() { try { facade(); } catch (caught) { return caught === error; } }
var attemptBefore = attempts;
readShadow();
globalThis.result = [calledBeforeDeclaration, attemptBefore, capture(), capture(), attempts, escape() === undefined,
  environment.NODE_ENV, read()].join("|");
`;
  const run = (compactFirstUse) => {
    writeFileSync(bundle, source);
    lowerBlockScoping(directory, { compact: true, compactFirstUse });
    const output = readFileSync(bundle, "utf8");
    const device = {};
    runInNewContext(output, device);
    assert.equal(device.result, "true|0|true|true|1|true|production|47");
    return output;
  };
  assert.match(run(false), /roku-inline-require:aaaaaaaaaaaaaaaaaaaa/);
  const compact = run(true);
  assert.doesNotMatch(compact, /roku-inline-require:aaaaaaaaaaaaaaaaaaaa/);
  assert.match(compact, /roku-inline-require:bbbbbbbbbbbbbbbbbbbb/);
  assert.match(compact, /roku-inline-require:cccccccccccccccccccc/);
});

test("first-use modules can cache a factory without its single-property object", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "rnr-direct-module-factory-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const bundle = join(directory, "index.js");
  writeFileSync(
    bundle,
    `
var keys = Object.getOwnPropertyNames;
var init = (factory, value, failure) => function run() {
  if (failure) throw failure[0];
  try { return factory && (value = (0, factory[keys(factory)[0]])(factory = 0)), value; }
  catch (error) { throw failure = [error], error; }
};
var error = {}, attempts = 0;
var test = init({"module/cache.ts"() {
  globalThis.reentrant = test();
  attempts++;
  return 42;
}});
var fail = init({"module/fail.ts"() { attempts++; throw error; }});
var inspectName = init({"module/reflect.ts"() { return arguments.callee.name; }});
var facade = init({"roku-inline-require:cccccccccccccccccccc"() { return test(); }});
function capture() { try { fail(); } catch (cause) { return cause === error; } }
globalThis.result = [attempts, facade(), test(), globalThis.reentrant === undefined,
  capture(), capture(), attempts, inspectName()].join("|");
`,
  );
  lowerBlockScoping(directory, { compact: true, compactFirstUse: true });
  const output = readFileSync(bundle, "utf8");
  const device = {};
  runInNewContext(output, device);
  assert.equal(device.result, "0|42|42|true|true|true|2|module/reflect.ts");
  assert.doesNotMatch(output, /module\/(?:cache|fail)\.ts/);
  assert.match(output, /module\/reflect\.ts/);
});

test("a cache gives the same files as lowering, and only a lowering input is a miss", async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "rnr-block-scoping-cache-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { build } = await import("esbuild");
  const app = (text) => {
    writeFileSync(join(scratch, "app.ts"), text);
    return build({
      entryPoints: [join(scratch, "app.ts")],
      bundle: true,
      format: "iife",
      minify: true,
      sourcemap: true,
      outfile: join(scratch, "out", "index.js"),
      logLevel: "silent",
    });
  };
  const read = () =>
    ["index.js", "index.js.map"].map((name) => readFileSync(join(scratch, "out", name), "utf8"));
  const cache = createBuildCache({ directory: join(scratch, "cache") });
  const source = (n) =>
    `const out = []; for (const v of [${n}]) out.push(() => v); console.log(out.map((g) => g()));`;

  await app(source(1));
  lowerBlockScoping(join(scratch, "out"), { compact: true });
  const uncached = read();

  await app(source(1));
  lowerBlockScoping(join(scratch, "out"), { compact: true, cache });
  assert.deepEqual([cache.stats.hits, cache.stats.stored], [0, 1], "first use compiles and stores");
  assert.deepEqual(read(), uncached, "the cache changes nothing about the output");

  await app(source(1));
  lowerBlockScoping(join(scratch, "out"), { compact: true, cache });
  assert.deepEqual(
    [cache.stats.hits, cache.stats.stored],
    [1, 1],
    "the same bundle is served from the cache",
  );
  assert.deepEqual(read(), uncached, "and is byte-identical, source map included");

  await app(source(2));
  lowerBlockScoping(join(scratch, "out"), { compact: true, cache });
  assert.equal(cache.stats.hits, 1, "a changed bundle misses");
  assert.notDeepEqual(read(), uncached);

  await app(source(1));
  lowerBlockScoping(join(scratch, "out"), { compact: false, cache });
  assert.equal(cache.stats.hits, 1, "other options miss");
  const readable = read();
  await app(source(1));
  lowerBlockScoping(join(scratch, "out"), { compact: false, cache });
  assert.equal(cache.stats.hits, 2);
  assert.deepEqual(read(), readable);

  // The same bundle at another path is another key: the source map is composed against the path.
  mkdirSync(join(scratch, "other"));
  writeFileSync(join(scratch, "other", "index.js"), readFileSync(join(scratch, "out", "index.js")));
  const before = cache.stats.hits;
  lowerBlockScoping(join(scratch, "other"), { compact: true, cache });
  assert.equal(cache.stats.hits, before);
});
