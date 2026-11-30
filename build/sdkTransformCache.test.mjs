import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import {
  createSdkTransformCache,
  sdkConfigFingerprint,
  sdkToolFingerprint,
  sdkTransformKey,
  transformKeyPath,
} from "./sdkTransformCache.mjs";

const scratch = (t) => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "rnr-sdk-cache-")));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
};
const write = (path, text) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};

/** A project with a fake `@roku-sdk/tooling` and the dependency its compiler loads. */
function fakeProject(
  t,
  { version = "1.0.0", compiler = "// compiler v1\n", dependency = "1.0.0" } = {},
) {
  const root = scratch(t);
  const tooling = join(root, "node_modules/@roku-sdk/tooling");
  write(
    join(tooling, "package.json"),
    JSON.stringify({ name: "@roku-sdk/tooling", version, dependencies: { babelish: "*" } }),
  );
  write(join(tooling, "src/tooling-utils/typescript/solid-plugin.ts"), compiler);
  write(join(tooling, "src/tooling-utils/block-scoping-transformer/transform.ts"), "// scopes\n");
  write(join(tooling, "src/tooling-utils/unrelated.ts"), "// not part of the compilation\n");
  write(
    join(tooling, "node_modules/babelish/package.json"),
    JSON.stringify({ name: "babelish", version: dependency }),
  );
  return { root, tooling };
}

test("the tool fingerprint follows the SDK version, compiler source, dependencies and Babel config", (t) => {
  const base = sdkToolFingerprint(fakeProject(t).root, scratch(t));
  assert.match(base, /^[0-9a-f]{64}$/);
  assert.equal(
    base,
    sdkToolFingerprint(fakeProject(t).root, scratch(t)),
    "the same install gives the same fingerprint",
  );
  assert.notEqual(
    base,
    sdkToolFingerprint(fakeProject(t, { version: "1.0.1" }).root, scratch(t)),
    "tooling version",
  );
  assert.notEqual(
    base,
    sdkToolFingerprint(fakeProject(t, { compiler: "// patched\n" }).root, scratch(t)),
    "compiler source",
  );
  assert.notEqual(
    base,
    sdkToolFingerprint(fakeProject(t, { dependency: "1.0.1" }).root, scratch(t)),
    "a dependency version",
  );
  const project = fakeProject(t);
  write(join(project.tooling, "src/tooling-utils/unrelated.ts"), "// edited\n");
  assert.equal(
    base,
    sdkToolFingerprint(project.root, scratch(t)),
    "files the compiler does not load do not matter",
  );
  const cwd = scratch(t);
  const before = sdkToolFingerprint(project.root, cwd);
  write(join(cwd, "babel.config.json"), "{}");
  const withConfig = sdkToolFingerprint(project.root, cwd);
  assert.notEqual(before, withConfig, "a Babel config the compiler can discover");
  write(join(cwd, "babel.config.json"), '{"plugins":[]}');
  assert.notEqual(withConfig, sdkToolFingerprint(project.root, cwd), "and its contents");
  assert.equal(sdkToolFingerprint(scratch(t)), undefined, "no installed SDK, no fingerprint");
});

test("the configuration fingerprint follows every option and ignores key order and functions", () => {
  const config = {
    dev: true,
    app: { logger: { baseLogLevel: "INFO" }, perfetto: { filter: () => true } },
    pipeline: { build: {} },
  };
  const base = sdkConfigFingerprint(config);
  assert.equal(
    base,
    sdkConfigFingerprint({
      pipeline: { build: {} },
      app: { perfetto: { filter: () => false }, logger: { baseLogLevel: "INFO" } },
      dev: true,
    }),
  );
  assert.notEqual(base, sdkConfigFingerprint({ ...config, dev: false }));
  assert.notEqual(
    base,
    sdkConfigFingerprint({ ...config, app: { ...config.app, logger: { baseLogLevel: "DEBUG" } } }),
  );
  assert.notEqual(base, sdkConfigFingerprint({ ...config, lowerArrayDestructuring: false }));
  // State the SDK updates during a run is not an option.
  assert.equal(
    base,
    sdkConfigFingerprint({ ...config, flushImageCache: true, __lastSideloadSucceeded: true }),
  );
  assert.equal(
    sdkConfigFingerprint({
      get broken() {
        throw Error("unreadable");
      },
    }),
    undefined,
    "a configuration that cannot be described turns the cache off",
  );
  const cyclic = { dev: true };
  cyclic.self = cyclic;
  assert.match(sdkConfigFingerprint(cyclic), /^[0-9a-f]{64}$/);
});

test("the key follows the source, the path, the tools and the options", () => {
  const environment = { tool: "tool-a", config: "config-a" };
  const base = {
    environment,
    path: "/project/src/a.ts",
    source: Buffer.from("export const a = 1"),
  };
  const key = sdkTransformKey(base);
  assert.equal(key, sdkTransformKey({ ...base, source: Buffer.from("export const a = 1") }));
  assert.notEqual(key, sdkTransformKey({ ...base, source: Buffer.from("export const a = 2") }));
  assert.notEqual(key, sdkTransformKey({ ...base, path: "/project/src/b.ts" }));
  assert.notEqual(
    key,
    sdkTransformKey({ ...base, environment: { ...environment, tool: "tool-b" } }),
  );
  assert.notEqual(
    key,
    sdkTransformKey({ ...base, environment: { ...environment, config: "config-b" } }),
  );
});

test("an installed package keeps its key when only the install location changes", () => {
  const a =
    "/p/node_modules/.pnpm/react-native-roku@file+vendor+rnr-1.tgz/node_modules/react-native-roku/src/index.ts";
  const b =
    "/p/node_modules/.pnpm/react-native-roku@file+vendor+rnr-2.tgz/node_modules/react-native-roku/src/index.ts";
  assert.equal(transformKeyPath(a), "/node_modules/react-native-roku/src/index.ts");
  assert.equal(transformKeyPath(a), transformKeyPath(b));
  assert.notEqual(
    transformKeyPath(a),
    transformKeyPath(a.replace("/src/index.ts", "/src/other.ts")),
  );
  // Other files, and builds that match paths for Perfetto, keep the whole path.
  assert.equal(transformKeyPath("/p/packages/x/a.ts"), "/p/packages/x/a.ts");
  assert.equal(transformKeyPath(a, { fullPaths: true }), a);
  const environment = { tool: "t", config: "c" };
  const key = (path) => sdkTransformKey({ environment, path, source: "x" });
  assert.equal(key(a), key(b));
  assert.notEqual(key("/p/packages/x/a.ts"), key("/q/packages/x/a.ts"));
  assert.notEqual(
    sdkTransformKey({ environment, path: a, source: "x", fullPaths: true }),
    sdkTransformKey({ environment, path: b, source: "x", fullPaths: true }),
  );
});

/** Builds one entry with esbuild, a fake `esbuild:solid` compiler, and the cache plugin. */
async function buildWith(root, { config, calls, compile }) {
  const caching = createSdkTransformCache({ environment: {} });
  caching.observe(config);
  const solid = {
    name: "esbuild:solid",
    setup(builder) {
      builder.onLoad({ filter: /\.(?:ts|tsx)$/ }, async (args) => {
        calls.push(args.path);
        return compile(args);
      });
    },
  };
  const messages = [];
  const log = console.log;
  console.log = (line) => messages.push(line);
  try {
    const result = await build({
      entryPoints: [join(root, "src/entry.ts")],
      bundle: true,
      write: false,
      format: "esm",
      logLevel: "silent",
      absWorkingDir: root,
      plugins: [caching.plugin, solid],
    });
    return { text: result.outputFiles[0].text, summary: { ...caching.summary }, messages };
  } finally {
    console.log = log;
  }
}

test("unchanged files are answered from the cache and changed files are compiled again", async (t) => {
  const { root } = fakeProject(t);
  write(
    join(root, "src/entry.ts"),
    'import { a } from "./a.ts"; import { b } from "./b.ts"; console.log(a, b);',
  );
  write(join(root, "src/a.ts"), "export const a = 1;");
  write(join(root, "src/b.ts"), "export const b = 2;");
  const config = { rootDir: root, dev: false, app: {} };
  const compile = async (args) => {
    return {
      contents: readFileSync(args.path, "utf8").replace(
        /= (\d+);/g,
        (_, digits) => `= ${Number(digits) + 100};`,
      ),
      loader: "js",
    };
  };
  const first = await buildWith(root, { config, calls: [], compile });
  assert.deepEqual([first.summary.hits, first.summary.compiled], [0, 3]);
  const calls = [];
  const second = await buildWith(root, { config, calls, compile });
  assert.deepEqual([second.summary.hits, second.summary.compiled], [3, 0]);
  assert.deepEqual(calls, [], "the SDK compiler did not run for unchanged files");
  assert.equal(second.text, first.text, "the bundle is identical with a warm cache");
  assert.match(second.messages.join("\n"), /3 reused, 0 compiled/);

  write(join(root, "src/b.ts"), "export const b = 3;");
  const changed = await buildWith(root, { config, calls: ((calls.length = 0), calls), compile });
  assert.deepEqual([changed.summary.hits, changed.summary.compiled], [2, 1]);
  assert.deepEqual(calls, [join(root, "src/b.ts")], "only the changed file was compiled");
  assert.notEqual(changed.text, first.text);

  // A different option or tool version never reads the other build's entries.
  const other = await buildWith(root, { config: { ...config, dev: true }, calls: [], compile });
  assert.deepEqual([other.summary.hits, other.summary.compiled], [0, 3]);
  write(
    join(root, "node_modules/@roku-sdk/tooling/package.json"),
    JSON.stringify({
      name: "@roku-sdk/tooling",
      version: "2.0.0",
      dependencies: { babelish: "*" },
    }),
  );
  const upgraded = await buildWith(root, { config, calls: [], compile });
  assert.deepEqual([upgraded.summary.hits, upgraded.summary.compiled], [0, 3]);
});

test("results that are not plain compiled code are never stored", async (t) => {
  const { root } = fakeProject(t);
  write(join(root, "src/entry.ts"), 'import "./a.ts";');
  write(join(root, "src/a.ts"), "console.log(1);");
  const config = { rootDir: root, dev: false, app: {} };
  const compile = async (args) => ({
    contents: readFileSync(args.path, "utf8"),
    loader: "js",
    warnings: [{ text: "careful" }],
  });
  await buildWith(root, { config, calls: [], compile });
  const again = await buildWith(root, { config, calls: [], compile });
  assert.deepEqual([again.summary.hits, again.summary.compiled], [0, 2]);
});

test("without a configuration, a disabled cache or an SDK compiler, files pass straight through", async (t) => {
  const { root } = fakeProject(t);
  write(join(root, "src/entry.ts"), 'import "./a.ts";');
  write(join(root, "src/a.ts"), "console.log(1);");
  const compile = async (args) => ({ contents: readFileSync(args.path, "utf8"), loader: "js" });
  const off = createSdkTransformCache({ environment: { RNR_BUILD_CACHE: "off" } });
  off.observe({ rootDir: root, dev: false, app: {} });
  const calls = [];
  const solid = {
    name: "esbuild:solid",
    setup: (builder) =>
      builder.onLoad({ filter: /\.ts$/ }, async (args) => (calls.push(args.path), compile(args))),
  };
  for (const run of [1, 2])
    await build({
      entryPoints: [join(root, "src/entry.ts")],
      bundle: true,
      write: false,
      logLevel: "silent",
      plugins: [off.plugin, solid],
    });
  assert.equal(calls.length, 4, "every load compiled, twice over");
  const unobserved = createSdkTransformCache({ environment: {} });
  const before = calls.length;
  await build({
    entryPoints: [join(root, "src/entry.ts")],
    bundle: true,
    write: false,
    logLevel: "silent",
    plugins: [unobserved.plugin, solid],
  });
  assert.equal(calls.length - before, 2);
  // No esbuild:solid plugin: nothing to cache, and the build still works.
  const alone = createSdkTransformCache({ environment: {} });
  alone.observe({ rootDir: root, dev: false, app: {} });
  const result = await build({
    entryPoints: [join(root, "src/entry.ts")],
    bundle: true,
    write: false,
    logLevel: "silent",
    plugins: [alone.plugin],
  });
  assert.match(result.outputFiles[0].text, /console\.log\(1\)/);
});
