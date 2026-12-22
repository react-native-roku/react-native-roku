import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { rokuPlugin } from "./esbuild.mjs";
import { appReactCompiler } from "./reactCompiler.mjs";
import { packageRoot } from "./index.mjs";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const require = createRequire(import.meta.url);
test("the public frontend plugin resolves React once and rejects unadapted native/SDK imports", async () => {
  const compile = (contents) =>
    build({
      stdin: { contents, resolveDir: packageRoot },
      write: false,
      bundle: true,
      format: "esm",
      platform: "neutral",
      plugins: [rokuPlugin({ root: packageRoot })],
      logLevel: "silent",
      metafile: true,
    });
  const result = await compile(
    'export {View} from "react-native"; export {useState} from "react";',
  );
  const inputs = Object.keys(result.metafile.inputs);
  assert.equal(inputs.filter((path) => path.endsWith("react/cjs/react.development.js")).length, 1);
  assert.ok(inputs.some((path) => path.endsWith("src/react-native/primitives.ts")));
  await assert.rejects(
    compile('import "react-native/Libraries/Unknown";'),
    /Private React Native import/,
  );
  await assert.rejects(
    compile('import "@roku-sdk/runtime/lifecycle";'),
    /SDK mechanics belong in the bootstrap/,
  );
  assert.ok(require.resolve("react-native-roku/build/esbuild"));
});

test("source variants preserve package tree shaking metadata and keep effectful modules", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-tree-shaking-"));
  const write = (path, contents) => {
    const target = resolve(root, path);
    mkdirSync(resolve(target, ".."), { recursive: true });
    writeFileSync(target, contents);
  };
  try {
    write("package.json", '{"name":"consumer","type":"module"}');
    write(
      "node_modules/icons/package.json",
      '{"name":"icons","type":"module","main":"index.js","sideEffects":false}',
    );
    write(
      "node_modules/icons/index.js",
      'export {Used} from "./used.js";export {Unused} from "./unused.js";',
    );
    write("node_modules/icons/used.js", 'export const Used="wrong-shared-source";');
    write("node_modules/icons/used.roku.js", 'export const Used="selected-roku-source";');
    write(
      "node_modules/icons/unused.js",
      "globalThis.UNUSED_ICON_SIDE_EFFECT();export const Unused=1;",
    );
    write("effects.js", "globalThis.APPLICATION_SIDE_EFFECT();");
    const result = await build({
      stdin: {
        contents: 'import "./effects.js";export {Used} from "icons";',
        resolveDir: root,
      },
      bundle: true,
      write: false,
      format: "esm",
      plugins: [rokuPlugin({ root })],
    });
    const text = result.outputFiles[0].text;
    assert.match(text, /selected-roku-source/);
    assert.match(text, /APPLICATION_SIDE_EFFECT/);
    assert.doesNotMatch(text, /UNUSED_ICON_SIDE_EFFECT|wrong-shared-source/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a default import of a Babel-compiled CommonJS library follows Metro, whatever the package type", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-default-interop-"));
  const write = (path, contents) => {
    const target = resolve(root, path);
    mkdirSync(resolve(target, ".."), { recursive: true });
    writeFileSync(target, contents);
  };
  const marker = '"use strict";Object.defineProperty(exports,"__esModule",{value:true});';
  try {
    write("package.json", '{"name":"consumer","type":"module"}');
    write(
      "node_modules/babel-lib/package.json",
      '{"name":"babel-lib","main":"index.js","sideEffects":false}',
    );
    write(
      "node_modules/babel-lib/index.js",
      `${marker}exports.default=class Client{};exports.helper=function(){return "helper"};` +
        'Object.defineProperty(exports,"lazy",{enumerable:true,get(){return 7}});',
    );
    // Plain CommonJS: both bundlers give the whole module.exports as the default.
    write("node_modules/plain-lib/package.json", '{"name":"plain-lib","main":"index.js"}');
    write("node_modules/plain-lib/index.js", "module.exports = function plain() {};");
    // A library that is itself an ES module is not touched.
    write("node_modules/esm-lib/package.json", '{"name":"esm-lib","type":"module","main":"i.js"}');
    write("node_modules/esm-lib/i.js", "export default 'esm-default'; export const esm = 1;");
    // A Babel library with a default export the app reaches from a package of type commonjs.
    write("legacy/package.json", '{"type":"commonjs"}');
    write(
      "legacy/entry.js",
      'import Client from "babel-lib"; export const fromCommonJsFile = typeof Client;',
    );
    const run = async (contents, { file = "app.js", extra = {} } = {}) => {
      write(file, contents);
      const result = await build({
        entryPoints: [resolve(root, file)],
        bundle: true,
        write: false,
        format: "esm",
        platform: "neutral",
        plugins: [rokuPlugin({ root })],
        logLevel: "silent",
        ...extra,
      });
      const text = result.outputFiles[0].text;
      return import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
    };
    // A type: module file (the starter app) and a .mjs file get the Babel rule.
    const app = await run(
      [
        'import Client, { helper, lazy } from "babel-lib";',
        'import * as everything from "babel-lib";',
        'import plain from "plain-lib";',
        'import esm, { esm as named } from "esm-lib";',
        "export const result = {",
        "  client: typeof Client, helper: helper(), lazy,",
        "  star: typeof everything.default, starHelper: typeof everything.helper,",
        "  plain: typeof plain, esm, named,",
        "};",
        'export const lazyImport = import("babel-lib").then((m) => typeof m.default);',
      ].join("\n"),
    );
    assert.deepEqual(app.result, {
      client: "function",
      helper: "helper",
      lazy: 7,
      star: "function",
      starHelper: "function",
      plain: "function",
      esm: "esm-default",
      named: 1,
    });
    assert.equal(await app.lazyImport, "function");
    const mjs = await run('import Client from "babel-lib"; export const type = typeof Client;', {
      file: "app.mjs",
    });
    assert.equal(mjs.type, "function");
    // require() returns module.exports in both bundlers, and a CommonJS file is not rewrapped.
    const required = await run(
      'export const type = typeof require("babel-lib").default; export const keys = Object.keys(require("babel-lib")).sort().join();',
      { file: "required.cjs" },
    );
    assert.equal(required.type, "function");
    assert.equal(required.keys, "default,helper,lazy");
    const legacy = await run('export { fromCommonJsFile } from "./legacy/entry.js";');
    assert.equal(legacy.fromCommonJsFile, "function");
    // Tree shaking metadata of the package survives: an unused import is dropped.
    const dropped = await build({
      stdin: { contents: 'import Unused from "babel-lib"; export const x = 1;', resolveDir: root },
      bundle: true,
      write: false,
      format: "esm",
      platform: "neutral",
      plugins: [rokuPlugin({ root })],
    });
    assert.doesNotMatch(dropped.outputFiles[0].text, /Client/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("migration: a packaged Expo Symbol renders on the first pass without running its effect", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-symbol-first-paint-"));
  writeFileSync(resolve(root, "roku.config.json"), '{"legacyAdapters":true}');
  const file = resolve(root, "node_modules/expo-symbols/build/SymbolView.js");
  try {
    mkdirSync(resolve(file, ".."), { recursive: true });
    writeFileSync(resolve(root, "package.json"), "{}");
    writeFileSync(
      file,
      `
      import { loadAsync } from 'expo-font';
      import { useState, useEffect } from 'react';
      export function SymbolView(font) {
        const [loaded, setLoaded] = useState(false);
        useEffect(() => {
          loadAsync({[font.name]: { uri: font.font }}).then(() => setLoaded(true));
        }, []);
        return loaded ? "chevron" : "";
      }
    `,
    );
    const result = await build({
      entryPoints: [file],
      bundle: true,
      format: "esm",
      write: false,
      plugins: [
        {
          name: "first-render",
          setup(builder) {
            builder.onResolve({ filter: /^(react|expo-font)$/ }, ({ path }) => ({
              path,
              namespace: "first-render",
            }));
            builder.onLoad({ filter: /.*/, namespace: "first-render" }, ({ path }) => ({
              contents:
                path === "react"
                  ? 'export const useState = initial => [typeof initial === "function" ? initial() : initial]; export const useEffect = () => {};'
                  : 'export const isLoaded = family => family === "Packaged"; export const loadAsync = () => { throw Error("effect ran"); };',
            }));
          },
        },
        rokuPlugin({ root }),
      ],
    });
    const { SymbolView } = await import(
      "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64")
    );
    assert.equal(SymbolView({ name: "Packaged" }), "chevron");
    assert.equal(SymbolView({ name: "Missing" }), "");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an esbuild consumer can read a static context of translation files", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-translation-context-"));
  try {
    writeFileSync(resolve(root, "package.json"), '{"type":"module"}');
    mkdirSync(resolve(root, "messages/fr"), { recursive: true });
    writeFileSync(resolve(root, "messages/fr/welcome.json"), '{"start":"Commencer"}');
    writeFileSync(resolve(root, "messages/fr/unused.txt"), "Must not enter the module context.");
    writeFileSync(
      resolve(root, "index.ts"),
      String.raw`
        const context = require.context("./messages", true, /\.json$/);
        const shallow = require.context("./messages", false, /\.json$/);
        const unrelated = (require: { context(): number }) => require.context();
        export const result = [context.keys(), context("./fr/welcome.json"), shallow.keys(),
          unrelated({ context: () => 42 })];
      `,
    );
    const result = await build({
      absWorkingDir: root,
      entryPoints: ["index.ts"],
      bundle: true,
      write: false,
      format: "esm",
      plugins: [rokuPlugin({ root })],
    });
    const code = result.outputFiles[0].text;
    assert.doesNotMatch(code, /Must not enter/);
    const loaded = await import(
      "data:text/javascript;base64," + Buffer.from(code).toString("base64")
    );
    assert.deepEqual(loaded.result, [["./fr/welcome.json"], { start: "Commencer" }, [], 42]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a TypeScript module can use a static context and an async generator together", async (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-context-generator-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(resolve(root, "package.json"), '{"type":"module"}');
  mkdirSync(resolve(root, "messages"));
  writeFileSync(resolve(root, "messages/welcome.json"), '{"start":"Commencer"}');
  writeFileSync(
    resolve(root, "index.ts"),
    String.raw`
      const context = require.context("./messages", false, /\.json$/);
      export async function* messages() {
        for (const key of context.keys()) {
          const read = () => context(key);
          yield await Promise.resolve(read());
        }
      }
    `,
  );
  for (const compiler of [false, true]) {
    const result = await build({
      absWorkingDir: root,
      entryPoints: ["index.ts"],
      bundle: true,
      write: false,
      format: "esm",
      plugins: [
        ...(compiler ? [appReactCompiler(root, resolve(root, ".roku"))] : []),
        rokuPlugin({ root, expandAppContexts: !compiler }),
      ],
    });
    const code = result.outputFiles[0].text;
    assert.doesNotMatch(code, /async function\*|\.context\(/);
    const loaded = await import(
      "data:text/javascript;base64," + Buffer.from(code).toString("base64")
    );
    assert.deepEqual(await loaded.messages().next(), {
      value: { start: "Commencer" },
      done: false,
    });
  }
});
