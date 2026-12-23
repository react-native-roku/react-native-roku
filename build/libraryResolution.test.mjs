import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { rokuPlugin } from "./esbuild.mjs";
import { packageRoot } from "./index.mjs";
import { prepareRokuProject } from "./project.mjs";
import {
  browserRemap,
  entryByPreference,
  exportsNeedPreference,
  preferredEntryFile,
  resolveExports,
  splitSpecifier,
} from "./packageResolution.mjs";
import { isPromisePolyfill, nodeBuiltinName, nodeShimFile, standInFile } from "./nodeBuiltins.mjs";
import { hasFlowPragma, stripFlow } from "./flowStrip.mjs";
import { iconFontAssets, iconFontsIn, iconSetNamesImported } from "./iconFonts.mjs";
const require = createRequire(import.meta.url);
const { withRoku } = require("./metro.cjs");
const { packageRokuMetroAsset } = require("./assets.cjs");

function fixture(files) {
  const root = realpathSync(mkdtempSync(resolve(tmpdir(), "roku-library-resolution-")));
  for (const [path, contents] of Object.entries(files)) {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, contents);
  }
  return root;
}
/** Bundles `entry` like the Roku frontend does and runs it; returns what it exported and warned. */
async function run(files, entry = 'export * from "./entry.js";', { dev = true } = {}) {
  const root = fixture({
    "package.json": '{"name":"app"}',
    // The JSX runtime the Roku build always resolves from the app.
    "node_modules/react/package.json": '{"name":"react","main":"index.js"}',
    "node_modules/react/index.js": "module.exports = {};",
    "node_modules/react/jsx-runtime.js":
      "exports.jsx = exports.jsxs = (type, props) => ({ type, props });exports.Fragment = 'fragment';",
    ...files,
  });
  try {
    const result = await build({
      stdin: { contents: entry, resolveDir: root, loader: "js" },
      absWorkingDir: root,
      bundle: true,
      write: false,
      format: "iife",
      globalName: "app",
      platform: "neutral",
      jsx: "automatic",
      define: { __DEV__: String(dev) },
      plugins: [rokuPlugin({ root })],
      logLevel: "silent",
      metafile: true,
    });
    const warnings = [];
    const context = {
      URL,
      URLSearchParams,
      console: { warn: (...args) => warnings.push(args.join(" ")) },
    };
    runInNewContext(`${result.outputFiles[0].text};globalThis.result = app;`, context);
    return { exports: context.result, warnings, inputs: Object.keys(result.metafile.inputs) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const pkg = (name, manifest, files) => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, ...manifest }),
  ...Object.fromEntries(
    Object.entries(files).map(([path, contents]) => [`node_modules/${name}/${path}`, contents]),
  ),
});

test("migration: workspace query hooks share the app provider across React peer variants of the same version", async () => {
  const name = "@tanstack/react-query";
  const main = "index.mjs";
  const query = (version) =>
    pkg(
      name,
      { version, exports: "./" + main, peerDependencies: { react: "^18 || ^19" } },
      {
        [main]: `let client;
          export function QueryClientProvider(value) { client = value; }
          export function useQueryClient() {
            if (!client) throw Error("No QueryClient set, use QueryClientProvider to set one");
            return client;
          }`,
      },
    );
  const workspace = (version) =>
    Object.fromEntries(
      Object.entries(query(version)).map(([path, source]) => ["workspace/" + path, source]),
    );
  const shared = {
    ...query("5.102.8"),
    "entry.js": `import { QueryClientProvider } from "${name}";
      import { client } from "./workspace/hooks.js";
      QueryClientProvider("app");
      export const current = client();`,
    "workspace/hooks.js": `export { useQueryClient as client } from "${name}";`,
  };
  const sameVersion = await run({ ...shared, ...workspace("5.102.8") });
  assert.equal(sameVersion.exports.current, "app");
  assert.equal(sameVersion.inputs.filter((path) => path.endsWith(`${name}/${main}`)).length, 1);
  await assert.rejects(run({ ...shared, ...workspace("5.102.7") }), /No QueryClient set/);
  const explicit = await run({
    ...shared,
    ...workspace("4.43.0"),
    "metro.config.cjs": `module.exports = {
      resolver: {
        resolveRequest(context, specifier, platform) {
          const origin = specifier === "${name}"
            ? require("node:path").join(__dirname, "index.js")
            : context.originModulePath;
          return context.resolveRequest({ ...context, originModulePath: origin }, specifier, platform);
        }
      }
    };`,
  });
  assert.equal(explicit.exports.current, "app");
});

test("migration: Metro resolves the app and workspace QueryClientProvider from the same matching installation", (t) => {
  const name = "@tanstack/react-query";
  const query = pkg(
    name,
    { version: "5.102.8", main: "index.js", peerDependencies: { react: "^19" } },
    { "index.js": "" },
  );
  const directory = fixture({
    "package.json": '{"name":"app"}',
    ...query,
    ...Object.fromEntries(
      Object.entries(query).map(([path, source]) => ["workspace/" + path, source]),
    ),
  });
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const resolver = withRoku({ projectRoot: directory }).resolver;
  const context = {
    originModulePath: resolve(directory, "workspace/hooks.js"),
    resolveRequest: ({ originModulePath }, specifier) => ({
      type: "sourceFile",
      filePath: createRequire(originModulePath).resolve(specifier),
    }),
  };
  assert.equal(
    resolver.resolveRequest(context, name, "roku").filePath,
    resolve(directory, "node_modules", name, "index.js"),
  );
});

test("migration: esbuild honors Metro's require condition for a declared Query singleton", async () => {
  const name = "@tanstack/react-query";
  const appQuery = pkg(
    name,
    { version: "4.43.0", exports: { ".": { import: "./index.mjs", default: "./index.cjs" } } },
    {
      "index.mjs": 'export const client = "app-esm";',
      "index.cjs": 'exports.client = "app-commonjs";',
    },
  );
  const workspaceQuery = pkg(
    name,
    { version: "5.90.21", exports: "./index.mjs" },
    {
      "index.mjs":
        'export const client = "workspace"; export const keepPreviousData = (value) => value;',
    },
  );
  const result = await run({
    ...appQuery,
    ...Object.fromEntries(
      Object.entries(workspaceQuery).map(([path, source]) => ["workspace/" + path, source]),
    ),
    "metro.config.cjs": `module.exports = { resolver: {
      unstable_conditionNames: ["require", "react-native"],
      resolveRequest(context, specifier, platform) {
        return context.resolveRequest(
          { ...context, originModulePath: require("node:path").join(__dirname, "index.js") },
          specifier,
          platform,
        );
      },
    }};`,
    "entry.js": `import { client } from "${name}";
      import { read } from "./workspace/hooks.js";
      export const result = [client, ...read()];`,
    "workspace/hooks.js": `import { client, keepPreviousData } from "${name}";
      export const read = () => [client, typeof keepPreviousData];`,
  });
  assert.deepEqual(Array.from(result.exports.result), [
    "app-commonjs",
    "app-commonjs",
    "undefined",
  ]);
});

test("package exports are read in React Native order: react-native, browser, then the rest", () => {
  const exports = {
    ".": {
      types: "./index.d.ts",
      browser: { import: "./browser.mjs", default: "./browser.cjs" },
      "react-native": { import: "./native.mjs", default: "./native.cjs" },
      import: "./esm.mjs",
      default: "./index.cjs",
    },
    "./only-browser": { browser: "./b.js", default: "./d.js" },
    "./plain": { import: "./p.mjs", require: "./p.cjs" },
    "./features/*": { browser: "./web/*.js", "react-native": "./rn/*.js", default: "./node/*.js" },
  };
  assert.equal(entryByPreference(exports, ".", "import"), "./native.mjs");
  assert.equal(entryByPreference(exports, ".", "require"), "./native.cjs");
  assert.equal(entryByPreference(exports, "./only-browser"), "./b.js");
  assert.equal(entryByPreference(exports, "./plain", "require"), "./p.cjs");
  assert.equal(entryByPreference(exports, "./features/a"), "./rn/a.js");
  assert.equal(entryByPreference(exports, "./missing"), undefined);
  // Without a react-native entry the browser entry is next, then the ordinary ones.
  assert.equal(entryByPreference({ browser: "./b.js", default: "./d.js" }, "."), "./b.js");
  assert.equal(entryByPreference({ import: "./i.js", default: "./d.js" }, "."), "./i.js");
  assert.ok(exportsNeedPreference(exports));
  assert.ok(!exportsNeedPreference({ browser: "./b.js", default: "./d.js" }));
  assert.deepEqual(
    [...resolveExports({ ".": "./i.js" }, ".", new Set()).used],
    [],
    "a plain string uses no condition",
  );
  assert.deepEqual(splitSpecifier("@a/b/c/d"), { name: "@a/b", subpath: "./c/d" });
  assert.deepEqual(splitSpecifier("lib"), { name: "lib", subpath: "." });
});

test("an installed package that lists browser before react-native still gets the react-native file", () => {
  const root = fixture({
    ...pkg(
      "list",
      {
        exports: {
          "./react-native": {
            browser: "./web.mjs",
            "react-native": "./native.mjs",
            default: "./web.mjs",
          },
          ".": { browser: "./web.mjs", default: "./node.mjs" },
        },
      },
      { "web.mjs": "", "native.mjs": "", "node.mjs": "" },
    ),
  });
  try {
    assert.equal(
      preferredEntryFile("list/react-native", root),
      resolve(root, "node_modules/list/native.mjs"),
    );
    assert.equal(preferredEntryFile("list", root), resolve(root, "node_modules/list/web.mjs"));
    assert.equal(preferredEntryFile("not-installed", root), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("esbuild: axios-style packages take the react-native build, not the Node one", async () => {
  const { exports } = await run(
    {
      ...pkg(
        "http-client",
        {
          main: "./node.cjs",
          module: "./index.js",
          exports: {
            ".": {
              browser: { require: "./browser.cjs", default: "./index.js" },
              "react-native": { require: "./rn.cjs", default: "./rn.js" },
              default: { require: "./node.cjs", default: "./index.js" },
            },
          },
        },
        {
          "rn.js": 'export const which = "react-native";',
          "index.js": 'import "events";import "http";export const which = "node-or-browser";',
          "node.cjs": 'require("http");exports.which = "node";',
        },
      ),
      "entry.js": 'export {which} from "http-client";',
    },
    'export * from "./entry.js";',
  );
  assert.equal(exports.which, "react-native");
});

test("esbuild: package fields are read react-native, browser, module, main", async () => {
  const fields = {
    "react-native": "rn.js",
    browser: "browser.js",
    module: "module.js",
    main: "main.js",
  };
  const files = Object.fromEntries(
    Object.keys(fields).map((name) => [fields[name], `export const which = "${name}";`]),
  );
  for (const omit of [
    [],
    ["react-native"],
    ["react-native", "browser"],
    ["react-native", "browser", "module"],
  ]) {
    const manifest = Object.fromEntries(
      Object.entries(fields).filter(([name]) => !omit.includes(name)),
    );
    const { exports } = await run({
      ...pkg("fields", manifest, files),
      "entry.js": 'export {which} from "fields";',
    });
    assert.equal(exports.which, Object.keys(manifest)[0]);
  }
});

test("esbuild: a package's browser path map swaps files and false means an empty module", async () => {
  const { exports, warnings } = await run({
    ...pkg(
      "mapped",
      {
        main: "index.js",
        browser: {
          "./lib/transport.node.js": "./lib/transport.js",
          "./lib/gone": false,
          fs: false,
          ws: "./lib/socket.js",
        },
      },
      {
        "index.js":
          'import {transport} from "./lib/transport.node.js";import gone from "./lib/gone.js";import fs from "fs";import ws from "ws";export const out = {transport, gone: typeof gone, fs: typeof fs, ws};',
        "lib/transport.node.js": 'export const transport = "node";',
        "lib/transport.js": 'export const transport = "browser";',
        "lib/gone.js": 'throw new Error("must not load");',
        "lib/socket.js": 'export default "browser-socket";',
      },
    ),
    "entry.js": 'export {out} from "mapped";',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(exports.out)), {
    transport: "browser",
    gone: "object",
    fs: "object",
    ws: "browser-socket",
  });
  assert.deepEqual(warnings, [], "a package that disables fs itself needs no warning");
});

test("browserRemap reads the react-native map before the browser map", () => {
  const root = fixture({
    ...pkg(
      "uuid-like",
      { "react-native": { "./lib/rng.js": "./lib/rng-rn.js" }, browser: { "./lib/rng.js": false } },
      { "lib/rng.js": "" },
    ),
  });
  try {
    const directory = resolve(root, "node_modules/uuid-like/lib");
    assert.deepEqual(browserRemap("./rng", directory), {
      path: resolve(root, "node_modules/uuid-like/lib/rng-rn.js"),
    });
    assert.equal(browserRemap("./other", directory), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("esbuild applies object-form path maps to a bare package entry", async () => {
  const { exports, inputs } = await run({
    ...pkg(
      "mapped-entry",
      { main: "./lib/index.js", browser: { "./lib/index.js": "./lib/browser.js" } },
      {
        "lib/index.js": 'throw new Error("the Node entry must never run");',
        "lib/browser.js": 'module.exports = "browser entry";',
      },
    ),
    ...pkg(
      "disabled-entry",
      { main: "./index.js", browser: { "./index.js": false } },
      { "index.js": 'throw new Error("the disabled entry must never run");' },
    ),
    "entry.js": `
      import imported from "mapped-entry";
      export const values = [imported, require("mapped-entry")];
      export const disabled = require("disabled-entry");
    `,
  });
  assert.deepEqual(Array.from(exports.values), ["browser entry", "browser entry"]);
  assert.deepEqual(Object.keys(exports.disabled), []);
  assert.equal(
    inputs.some((name) => name.endsWith("/mapped-entry/lib/index.js")),
    false,
  );
});

test("esbuild: Node modules never fail the build; small ones are real, the rest warn once when used", async () => {
  const { exports, warnings } = await run({
    "entry.js": `
      import EventEmitter, { EventEmitter as Named } from "events";
      import { promisify, format, inherits } from "node:util";
      import assert from "assert";
      import { join, basename } from "path";
      import { parse } from "url";
      import fs, { readFileSync } from "fs";
      import { createServer } from "node:http";
      import zlib from "zlib";
      const emitter = new EventEmitter();
      const seen = [];
      emitter.once("x", (a) => seen.push(a));
      emitter.on("x", (a) => seen.push(a + 1));
      emitter.emit("x", 1);
      emitter.emit("x", 5);
      let thrown = "";
      try { assert.strictEqual(1, 2); } catch (error) { thrown = error.name; }
      assert.deepStrictEqual({ a: [1] }, { a: [1] });
      class Server extends zlib.Gzip {}
      export const out = {
        same: EventEmitter === Named,
        seen,
        formatted: format("%s is %d", "n", 4),
        promisified: typeof promisify((callback) => callback(null, 1)),
        joined: join("/a", "b", "../c"),
        base: basename("/x/y.txt", ".txt"),
        host: parse("http://example.com:81/a?b=1").hostname,
        thrown,
        read: typeof readFileSync,
        called: readFileSync("x"),
        fsDefault: typeof fs,
        server: createServer(() => {}),
        extended: new Server() instanceof Server,
      };
      export const before = warnings();
      function warnings() { return 0; }
    `.replace("export const before = warnings();\n      function warnings() { return 0; }", ""),
  });
  const out = JSON.parse(JSON.stringify(exports.out));
  assert.equal(out.same, true);
  assert.deepEqual(out.seen, [1, 2, 6]);
  assert.equal(out.formatted, "n is 4");
  assert.equal(out.joined, "/a/c");
  assert.equal(out.base, "y");
  assert.equal(out.host, "example.com");
  assert.equal(out.thrown, "AssertionError");
  assert.equal(out.read, "function");
  assert.equal(out.called, undefined);
  assert.equal(out.extended, true);
  // One warning per module, with the code, however often it is used.
  assert.equal(warnings.filter((text) => text.includes('"fs"')).length, 1);
  assert.equal(warnings.filter((text) => text.includes('"http"')).length, 1);
  assert.equal(warnings.filter((text) => text.includes('"zlib"')).length, 1);
  assert.ok(warnings.every((text) => text.startsWith("C40_NODE_BUILTIN ")));
});

test("esbuild: production builds are silent, and a package of the same name beats the shim", async () => {
  const silent = await run(
    { "entry.js": 'import fs from "fs";export const out = fs.readFileSync("a") === undefined;' },
    'export * from "./entry.js";',
    { dev: false },
  );
  assert.equal(silent.exports.out, true);
  assert.deepEqual(silent.warnings, []);
  const installed = await run({
    ...pkg(
      "events",
      { main: "index.js" },
      { "index.js": 'module.exports = "the app\'s own events";' },
    ),
    "entry.js": 'import events from "events";export const out = events;',
  });
  assert.equal(installed.exports.out, "the app's own events");
  assert.deepEqual(installed.warnings, []);
});

test("esbuild: React Native's promise polyfill files are small stand-ins over the native Promise", async () => {
  const { exports, warnings } = await run({
    "entry.js": `
      import "promise/setimmediate/done";
      import "promise/setimmediate/finally";
      import Extended from "promise/setimmediate/es6-extensions";
      import tracking from "promise/setimmediate/rejection-tracking";
      import * as named from "promise/setimmediate/rejection-tracking";
      const log = [];
      const done = Promise.resolve(3).done((value) => log.push(value));
      tracking.enable({ allRejections: true });
      named.enable();
      tracking.disable();
      export const out = {
        sameAsGlobal: Extended === Promise,
        finallyKind: typeof Promise.prototype.finally,
        doneKind: typeof Promise.prototype.done,
        doneReturns: done === undefined,
        enableKind: typeof tracking.enable,
      };
      export { log };
    `,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(exports.out)), {
    sameAsGlobal: true,
    finallyKind: "function",
    doneKind: "function",
    doneReturns: true,
    enableKind: "function",
  });
  // enable and disable are no-ops with one warning, however often they are called.
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^C40_NODE_BUILTIN .*unhandled promise rejections/);
  assert.equal(isPromisePolyfill("promise/setimmediate/done"), true);
  assert.equal(isPromisePolyfill("promise"), true);
  assert.equal(isPromisePolyfill("promise-polyfill"), false);
  assert.equal(isPromisePolyfill("react"), false);
  // Production builds are silent.
  const silent = await run(
    {
      "entry.js":
        'import tracking from "promise/setimmediate/rejection-tracking"; tracking.enable(); export const ok = true;',
    },
    'export * from "./entry.js";',
    { dev: false },
  );
  assert.deepEqual(silent.warnings, []);
  // A package the app installs is used as it is.
  const installed = await run({
    ...pkg(
      "promise",
      { main: "index.js" },
      {
        "index.js": 'module.exports = "the app\'s own promise";',
        "setimmediate/done.js": 'module.exports = "the app\'s own done";',
      },
    ),
    "entry.js": 'import done from "promise/setimmediate/done"; export const out = done;',
  });
  assert.equal(installed.exports.out, "the app's own done");
  assert.deepEqual(installed.warnings, []);
});

test("esbuild: react-dom is a stand-in for the calls libraries make", async () => {
  const { exports, warnings } = await run({
    ...pkg("react-dom", { main: "index.js" }, { "index.js": 'throw new Error("a DOM renderer");' }),
    "entry.js": `
      import { flushSync, createPortal } from "react-dom";
      import * as ReactDOM from "react-dom";
      let ran = 0;
      flushSync(() => { ran++; });
      ReactDOM.flushSync(() => { ran++; });
      export const out = { ran, portal: createPortal("child", {}) };
    `,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(exports.out)), { ran: 2, portal: "child" });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^C40_NODE_BUILTIN .*createPortal/);
  assert.ok(standInFile("react-dom"));
  assert.equal(standInFile("react"), null);
});

test("esbuild: .js files with JSX, and Flow files with a @flow pragma, build", async () => {
  const { exports, inputs } = await run({
    ...pkg(
      "flowy",
      { main: "index.js" },
      {
        "index.js": `/**
 * @flow strict
 */
import type {Node} from 'react';
import {type Props, makeLabel} from './label';
export type Local = {| +a: ?string |};
export default function Label({name}: Props): Node {
  const value = (name: any);
  return <span title={value}>{makeLabel<string>(name)}</span>;
}`,
        "label.js": `// @flow
export type Props = {name: string};
export function makeLabel<T>(value: T): T { return value; }`,
      },
    ),
    "entry.js": `import Label from "flowy";
export const jsx = <b>{1}</b>;
export const type = typeof Label;`,
  });
  assert.equal(exports.type, "function");
  assert.equal(exports.jsx.type, "b");
  assert.ok(inputs.some((path) => path.endsWith("flowy/label.js")));
});

test("Flow stripping handles the syntax libraries publish and leaves other files alone", () => {
  assert.ok(hasFlowPragma("/**\n * @flow strict-local\n */\nconst a = 1;"));
  assert.ok(hasFlowPragma("// @flow\nconst a = 1;"));
  assert.ok(!hasFlowPragma("// @noflow\nconst a = 1;"));
  assert.ok(!hasFlowPragma("const a = 1; // @flow later in the file"));
  const code = stripFlow(
    `// @flow
import typeof T from './t';
import {type A, B} from './b';
export type {A};
opaque type ID = string;
declare var __DEV__: boolean;
class K<T: Object> extends B<A> implements I { +x: number = 1; y: string; declare z: number; m(a?: number = 2): ?T { return (a: any); } }
export const f = async <T>(v: T): Promise<T> => v;
function g(x: number): boolean %checks { return !!x; }`,
    "/x/y.js",
  );
  const text = code.split("//# sourceMappingURL")[0];
  assert.doesNotMatch(
    text,
    /typeof T|type A|opaque|declare|implements|%checks|: number|Promise<|<T/,
  );
  assert.match(text, /import \{ B \} from/);
  assert.match(text, /x = 1/);
  assert.match(text, /return a;/);
  assert.doesNotMatch(text, /\by;|\bz;/);
  assert.throws(() => stripFlow("// @flow\nenum E {A, B}", "/x/e.js"), /Flow enums/);
});

test("Node module and stand-in names", () => {
  assert.equal(nodeBuiltinName("node:fs"), "fs");
  assert.equal(nodeBuiltinName("fs/promises"), "fs/promises");
  assert.equal(nodeBuiltinName("zustand"), null);
  assert.equal(nodeBuiltinName("react-dom"), null);
  assert.match(nodeShimFile("events"), /src[/\\]node[/\\]events\.cjs$/);
  assert.equal(nodeShimFile("fs"), null);
});

test("icon sets name the font a bundle needs, and only the sets in the bundle", () => {
  const expo = `import createIconSet from './createIconSet';
import font from './vendor/Fonts/Ionicons.ttf';
import glyphMap from './glyphmaps/Ionicons.json';
export default createIconSet(glyphMap, 'ionicons', font);`;
  const vectorIcons = `import createIconSet from './lib/create-icon-set';
const iconSet = createIconSet(glyphMap, 'Ionicons', 'Ionicons.ttf');`;
  const compiled = `const font_1 = require("./vendor/Fonts/Feather.ttf");
exports.default = (0, createIconSet_1.default)(glyphMap, 'feather', font_1);`;
  const root = fixture({
    "node_modules/@expo/vector-icons/build/Ionicons.js": expo,
    "node_modules/@expo/vector-icons/build/Feather.js": compiled,
    "node_modules/@expo/vector-icons/build/vendor/Fonts/Ionicons.ttf": "ionicons",
    "node_modules/@expo/vector-icons/build/vendor/Fonts/Feather.ttf": "feather",
    "node_modules/react-native-vector-icons/Ionicons.js": vectorIcons,
    "node_modules/react-native-vector-icons/Fonts/Ionicons.ttf": "Ionicons",
    "node_modules/other/Icons.js": expo,
  });
  try {
    const at = (path) => resolve(root, "node_modules", path);
    const packageDirectory = at("@expo/vector-icons");
    assert.deepEqual(
      iconFontsIn(expo, at("@expo/vector-icons/build/Ionicons.js"), packageDirectory),
      [{ family: "ionicons", file: at("@expo/vector-icons/build/vendor/Fonts/Ionicons.ttf") }],
    );
    const files = [
      at("@expo/vector-icons/build/Ionicons.js"),
      at("@expo/vector-icons/build/Feather.js"),
      at("react-native-vector-icons/Ionicons.js"),
      at("other/Icons.js"),
      at("@expo/vector-icons/build/vendor/Fonts/Ionicons.ttf"),
    ];
    assert.deepEqual(Object.keys(iconFontAssets(files)).sort(), [
      "Ionicons",
      "feather",
      "ionicons",
    ]);
    // A bundler that cannot drop unused sets packages the ones the app imports.
    assert.deepEqual(Object.keys(iconFontAssets(files, { only: new Set(["Feather"]) })), [
      "feather",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  assert.deepEqual(
    [
      ...iconSetNamesImported(
        `import {Ionicons, MaterialIcons as MI} from "@expo/vector-icons";
import Feather from "@expo/vector-icons/build/Feather";
const Fa = require("react-native-vector-icons/FontAwesome");
import {Other} from "somewhere-else";`,
      ),
    ].sort(),
    ["Feather", "FontAwesome", "Ionicons", "MaterialIcons"],
  );
});

test("FontAwesome multi-style sets package the families their React Native components request", (t) => {
  const packageName = "node_modules/react-native-vector-icons";
  const root = fixture({
    [`${packageName}/FontAwesome5.js`]: "export default createFA5iconSet(map, metadata, false);",
    [`${packageName}/FontAwesome6.js`]: "export default createFA6iconSet(map, metadata, false);",
    [`${packageName}/FontAwesome6Pro.js`]: "export default createFA6iconSet(map, metadata, true);",
    [`${packageName}/Fonts/FontAwesome5_Brands.ttf`]: "brands 5",
    [`${packageName}/Fonts/FontAwesome5_Regular.ttf`]: "regular 5",
    [`${packageName}/Fonts/FontAwesome5_Solid.ttf`]: "solid 5",
    [`${packageName}/Fonts/FontAwesome6_Brands.ttf`]: "brands 6",
    [`${packageName}/Fonts/FontAwesome6_Regular.ttf`]: "regular 6",
    [`${packageName}/Fonts/FontAwesome6_Solid.ttf`]: "solid 6",
    [`${packageName}/Fonts/FontAwesome6_Pro_Thin.ttf`]: "thin 6",
    [`${packageName}/Fonts/FontAwesome6_Pro_Sharp_Solid.ttf`]: "sharp 6",
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const at = (path) => resolve(root, packageName, path);
  const files = ["FontAwesome5.js", "FontAwesome6.js", "FontAwesome6Pro.js"].map(at);
  assert.deepEqual(iconFontAssets(files, { only: new Set(["FontAwesome5"]) }), {
    "FontAwesome5Brands-Regular": at("Fonts/FontAwesome5_Brands.ttf"),
    "FontAwesome5Free-Regular": at("Fonts/FontAwesome5_Regular.ttf"),
    "FontAwesome5Free-Solid": at("Fonts/FontAwesome5_Solid.ttf"),
  });
  assert.deepEqual(iconFontAssets(files, { only: new Set(["FontAwesome6", "FontAwesome6Pro"]) }), {
    "FontAwesome6Brands-Regular": at("Fonts/FontAwesome6_Brands.ttf"),
    "FontAwesome6Free-Regular": at("Fonts/FontAwesome6_Regular.ttf"),
    "FontAwesome6Free-Solid": at("Fonts/FontAwesome6_Solid.ttf"),
    "FontAwesome6Pro-Thin": at("Fonts/FontAwesome6_Pro_Thin.ttf"),
    "FontAwesome6Sharp-Solid": at("Fonts/FontAwesome6_Pro_Sharp_Solid.ttf"),
  });
});

test("esbuild: a .ttf import is a small description of the file", async () => {
  const { exports } = await run({
    "fonts/Face.ttf": "not really a font",
    "entry.js": 'import font from "./fonts/Face.ttf";export const out = font;',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(exports.out)), { uri: "fonts/Face.ttf", type: "ttf" });
});

test("Metro: Roku reads react-native then browser conditions, and answers Node modules", () => {
  const root = fixture({
    ...pkg(
      "list",
      {
        exports: {
          ".": { browser: "./web.js", "react-native": "./native.js", default: "./web.js" },
        },
      },
      { "web.js": "", "native.js": "" },
    ),
    ...pkg("events", { main: "index.js" }, { "index.js": "" }),
  });
  try {
    const calls = [];
    const config = withRoku(
      {
        projectRoot: root,
        resolver: {
          unstable_conditionsByPlatform: { ios: ["react-native"], web: ["browser"] },
          resolveRequest: (_context, name, platform) => {
            calls.push({ name, platform });
            if (name === "events") return { type: "sourceFile", filePath: "the-installed-events" };
            throw new Error(`Unable to resolve ${name}`);
          },
        },
      },
      { root },
    );
    assert.deepEqual(config.resolver.unstable_conditionsByPlatform, {
      ios: ["react-native"],
      web: ["browser"],
      roku: ["react-native", "browser"],
    });
    const context = { originModulePath: resolve(root, "App.js") };
    const resolveRequest = config.resolver.resolveRequest;
    assert.equal(
      resolveRequest(context, "list", "roku").filePath,
      resolve(root, "node_modules/list/native.js"),
    );
    // An installed package of a Node module's name wins; others get a shim or an empty module.
    assert.equal(resolveRequest(context, "events", "roku").filePath, "the-installed-events");
    assert.match(
      resolveRequest(context, "node:events", "roku").filePath,
      /src[/\\]node[/\\]events\.cjs$/,
    );
    assert.match(resolveRequest(context, "util", "roku").filePath, /src[/\\]node[/\\]util\.cjs$/);
    const empty = resolveRequest(context, "node:zlib", "roku").filePath;
    assert.equal(empty, resolve(root, ".roku/node-builtins/zlib.js"));
    assert.match(readFileSync(empty, "utf8"), /emptyModule\.cjs"\)\("zlib"\)/);
    assert.match(
      resolveRequest(context, "react-dom", "roku").filePath,
      /src[/\\]node[/\\]react-dom\.cjs$/,
    );
    // React Native's promise polyfill files: a stand-in file written for the build, and an
    // installed package wins.
    const promiseFile = resolveRequest(context, "promise/setimmediate/done", "roku").filePath;
    assert.equal(promiseFile, resolve(root, ".roku/node-builtins/promise__setimmediate__done.js"));
    assert.match(
      readFileSync(promiseFile, "utf8"),
      /promise\.cjs"\)\("promise\/setimmediate\/done"\)/,
    );
    // Other platforms are untouched.
    assert.throws(() => resolveRequest(context, "util", "android"), /Unable to resolve util/);
    assert.throws(
      () => resolveRequest(context, "promise/setimmediate/done", "android"),
      /Unable to resolve promise/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Metro: font files become a description, and image preparation is unchanged", async () => {
  const root = fixture({ "assets/Face.ttf": "not really a font" });
  try {
    const options = { root, generatedDirectory: resolve(root, ".roku/generated") };
    const prepared = await packageRokuMetroAsset(
      {
        name: "Face",
        type: "ttf",
        files: [resolve(root, "assets/Face.ttf")],
        scales: [1],
        httpServerLocation: "/assets/assets",
      },
      options,
    );
    assert.deepEqual(prepared.rokuSource, { font: true, uri: "assets/Face.ttf", type: "ttf" });
    await assert.rejects(
      packageRokuMetroAsset(
        { name: "x", type: "gif", files: [resolve(root, "assets/Face.ttf")], scales: [1] },
        options,
      ),
      /Unsupported Roku raster asset/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a build packages the icon fonts its bundle uses, and roku.config.json fonts win by name", async (t) => {
  const parent = resolve(packageRoot, ".local");
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(resolve(parent, "icon-fonts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(resolve(root, path, ".."), { recursive: true });
    writeFileSync(resolve(root, path), text);
  };
  const set = (name, family) =>
    write(
      `node_modules/@expo/vector-icons/build/${name}.js`,
      `import createIconSet from "./createIconSet";
import font from "./vendor/Fonts/${name}.ttf";
const glyphMap = { home: 1 };
export default createIconSet(glyphMap, "${family}", font);`,
    );
  write(
    "node_modules/@expo/vector-icons/package.json",
    '{"name":"@expo/vector-icons","sideEffects":false,"main":"build/Icons.js"}',
  );
  write(
    "node_modules/@expo/vector-icons/build/createIconSet.js",
    `import { Text } from "react-native";
import { createElement } from "react";
export default (glyphMap, fontFamily, font) => (props) =>
  createElement(Text, { style: { fontFamily } }, String.fromCodePoint(glyphMap[props.name]));`,
  );
  write(
    "node_modules/@expo/vector-icons/build/Icons.js",
    `export { default as Ionicons } from "./Ionicons";
export { default as Feather } from "./Feather";
export { default as Entypo } from "./Entypo";`,
  );
  set("Ionicons", "ionicons");
  set("Feather", "feather");
  set("Entypo", "entypo");
  for (const name of ["Ionicons", "Feather", "Entypo"])
    write(`node_modules/@expo/vector-icons/build/vendor/Fonts/${name}.ttf`, name + " bytes");
  write("assets/Mine.ttf", "my own bytes");
  write(
    "roku.config.json",
    JSON.stringify({
      name: "IconApp",
      entry: "src/App.tsx",
      fonts: {
        defaultFamily: "Mine",
        assets: { Mine: "./assets/Mine.ttf", feather: "./assets/Mine.ttf" },
      },
    }),
  );
  write(
    "src/App.tsx",
    `import { Ionicons, Feather } from "@expo/vector-icons";
export default function App() { return <><Ionicons name="home" /><Feather name="home" /></>; }`,
  );
  const result = await prepareRokuProject(root);
  // Ionicons is used and packaged; Entypo is in the package but unused, so it is left out;
  // Feather's family is already named in roku.config.json, which wins.
  const importedIonicons =
    "rnr-font:node_modules/@expo/vector-icons/build/vendor/Fonts/Ionicons.ttf";
  assert.deepEqual(Object.keys(result.fonts.assets).sort(), [
    "Mine",
    "feather",
    "ionicons",
    importedIonicons,
  ]);
  assert.equal(result.fonts.assets[importedIonicons], result.fonts.assets.ionicons);
  assert.equal(readFileSync(result.fonts.assets.ionicons, "utf8"), "Ionicons bytes");
  assert.equal(readFileSync(result.fonts.assets.feather, "utf8"), "my own bytes");
  const source = readFileSync(resolve(result.generated, "fontAssets.ts"), "utf8");
  assert.match(source, /"ionicons":font\d/);
});

test("esbuild: the plain file beats a .native file, a lone .native file is used, and .roku beats both", async () => {
  const files = {
    "node_modules/drawer/package.json": '{"name":"drawer","main":"index.js"}',
    "node_modules/drawer/index.js":
      'export {which} from "./Drawer";export {other} from "./Other";export {lone} from "./Lone";',
    "node_modules/drawer/Drawer.js": 'export const which = "web";',
    "node_modules/drawer/Drawer.native.js": 'export const which = "native";',
    "node_modules/drawer/Other.js": 'export const other = "plain";',
    "node_modules/drawer/Other.native.js": 'export const other = "native";',
    "node_modules/drawer/Other.roku.js": 'export const other = "roku";',
    "node_modules/drawer/Lone.native.js": 'export const lone = "native";',
  };
  const { exports } = await run({ ...files, "entry.js": 'export * from "drawer";' });
  assert.equal(exports.which, "web");
  assert.equal(exports.other, "roku");
  assert.equal(exports.lone, "native");
});

test("esbuild: require() takes the require condition and import takes import", async () => {
  const { exports } = await run({
    ...pkg(
      "dual",
      {
        exports: {
          "./helper": { node: "./node.js", import: "./esm.mjs", default: "./cjs.js" },
        },
      },
      {
        "esm.mjs": 'export default function helper() { return "esm"; }',
        "cjs.js": "module.exports = function helper() { return 'cjs'; };",
        "node.js": "module.exports = function helper() { return 'node'; };",
      },
    ),
    "lib.cjs": 'module.exports = require("dual/helper");',
    "entry.js":
      'import fromRequire from "./lib.cjs";import fromImport from "dual/helper";export const out = [fromRequire(), fromImport()];',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(exports.out)), ["cjs", "esm"]);
});

test("migration: both video imports select the installed fork's Roku entry in esbuild and Metro", async () => {
  const files = pkg(
    "react-native-video-roku",
    { roku: "src/index.roku.js", main: "plain.js" },
    {
      "src/index.roku.js": 'export default {source:"roku-video"};',
      "plain.js": 'throw Error("unexpected generic entry");',
    },
  );
  files["roku.config.json"] = '{"legacyAdapters":true}';
  const compiled = await run(
    files,
    'import a from "react-native-video"; import b from "react-native-video-roku"; export const same = a === b && b.source === "roku-video";',
  );
  assert.equal(compiled.exports.same, true);
  const root = fixture(files);
  try {
    const metro = withRoku({ projectRoot: root }).resolver.resolveRequest;
    for (const name of ["react-native-video", "react-native-video-roku"])
      assert.equal(
        metro({ originModulePath: resolve(root, "entry.js") }, name, "roku").filePath,
        resolve(root, "node_modules/react-native-video-roku/src/index.roku.js"),
      );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("migration: a missing fork or invalid Roku entry leaves the built-in video adapter available", () => {
  for (const entry of [undefined, "", "../outside.js", "missing.js"]) {
    const root = fixture({
      "roku.config.json": '{"legacyAdapters":true}',
      ...(entry === undefined ? {} : pkg("react-native-video-roku", { roku: entry }, {})),
    });
    try {
      const metro = withRoku({ projectRoot: root }).resolver.resolveRequest;
      assert.match(
        metro({ originModulePath: resolve(root, "entry.js") }, "react-native-video", "roku")
          .filePath,
        /reactNativeVideo\.ts$/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("a package selects a native leaf without enabling native files for other modules", async (t) => {
  const base = "src/components/TouchableRipple/TouchableRipple";
  const files = pkg(
    "react-native-paper",
    {
      main: "./index.js",
      "react-native": "./index.js",
      "react-native-roku": { nativeFiles: false, files: { [base]: "./" + base + ".native.js" } },
    },
    {
      "index.js": `export { default as ripple } from "./${base}"; export { default as unrelated } from "./other";`,
      [base + ".js"]: 'export default "DOM ripple";',
      [base + ".native.js"]: 'export default "native ripple";',
      "other.js": 'export default "regular sibling";',
      "other.native.js": 'export default "native sibling";',
    },
  );
  files["package.json"] = JSON.stringify({
    name: "app",
    dependencies: { "react-native-paper": "*" },
  });
  const { exports } = await run(files, 'export * from "react-native-paper";');
  assert.deepEqual({ ...exports }, { ripple: "native ripple", unrelated: "regular sibling" });
  const root = fixture(files);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const entry = resolve(root, "node_modules/react-native-paper/index.js");
  const metro = withRoku({ projectRoot: root }).resolver.resolveRequest;
  assert.equal(
    metro({ originModulePath: entry }, "./" + base, "roku").filePath,
    resolve(dirname(entry), base + ".native.js"),
  );
});

test("migration: a nested project adopts a hoisted video fork only when its own manifest opts in", (t) => {
  const parent = fixture({
    ...pkg(
      "react-native-video-roku",
      { roku: "index.roku.js" },
      { "index.roku.js": "export default 1;" },
    ),
    "nested/roku.config.json": '{"legacyAdapters":true}',
    "nested/package.json": '{"name":"replacement"}',
  });
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = resolve(parent, "nested");
  const context = { originModulePath: resolve(root, "entry.js") };
  const resolveVideo = () =>
    withRoku({ projectRoot: root }).resolver.resolveRequest(context, "react-native-video", "roku");
  assert.match(resolveVideo().filePath, /reactNativeVideo\.ts$/);
  writeFileSync(
    resolve(root, "package.json"),
    JSON.stringify({
      name: "replacement",
      dependencies: { "react-native-video-roku": "6.19.2-roku.1" },
    }),
  );
  assert.equal(
    resolveVideo().filePath,
    resolve(parent, "node_modules/react-native-video-roku/index.roku.js"),
  );
});

test("a library can isolate a phone SDK with one TV or Roku file and no registration", async (t) => {
  const guide = readFileSync(resolve(packageRoot, "docs/porting-a-library.md"), "utf8");
  const example = guide.split("**`picker.roku.js`**\n\n```js\n")[1].split("\n```")[0];
  for (const platform of ["tv", "roku"]) {
    const sibling = "picker." + platform + ".js";
    const files = pkg(
      "example-picker",
      { main: "index.js" },
      {
        "index.js": 'export * from "./picker";',
        "picker.js": 'import "missing-phone-sdk";',
        "picker.tv.js": 'throw Error("Roku variant should win");',
        [sibling]: example,
      },
    );
    const result = await run(files, 'export * from "example-picker";');
    assert.equal(result.exports.canPick(), false);
    await assert.rejects(result.exports.pick(), { code: "ERR_UNAVAILABLE" });
    const root = fixture({
      ...files,
      "package.json": '{"name":"app","dependencies":{"example-picker":"1"}}',
    });
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const entry = resolve(root, "node_modules/example-picker/index.js");
    const metro = withRoku({ projectRoot: root }).resolver.resolveRequest;
    assert.equal(
      metro({ originModulePath: entry }, "./picker", "roku").filePath,
      resolve(dirname(entry), sibling),
    );
  }
});
