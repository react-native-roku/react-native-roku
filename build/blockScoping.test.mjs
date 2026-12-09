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
