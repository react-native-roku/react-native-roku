import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildRenderHarness } from "./hostRender.mjs";
import {
  classes,
  classify,
  compareResults,
  detectFallbacks,
  headline,
  importTimeNativeCalls,
  inspectBundledFiles,
  inspectPackage,
  libraryWeight,
  mergeMetro,
  outcomeOf,
  packageHasNativeCode,
  parseBuildErrors,
  parseRenderOutput,
  renderCounts,
  renderReport,
  sanitize,
  stubbedKinds,
  suggestFix,
  summarize,
  topBlockers,
} from "./libraryScan.mjs";

const fixture = (files) => {
  const root = mkdtempSync(join(tmpdir(), "library-scan-fixture-"));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
};

test("scan consumers never resolve packages from the checkout enclosing the work directory", (t) => {
  const library = "fixture-library";
  const root = fixture({
    "node_modules/scan-ambient-fixture/index.js": "module.exports = true;",
    "checkout/compatibility/library-scan/libraries.json": JSON.stringify({
      source: {},
      libraries: [{ name: library, tv: 0, packages: [], imports: "" }],
    }),
    "package/package.json": '{"name":"react-native-roku","version":"1.0.0"}',
    "package/compatibility/registry.json": JSON.stringify({ modules: { [library]: {} } }),
    "package/examples/hello-roku/package.template.json":
      '{"dependencies":{"react":"1.0.0","@expo-google-fonts/inter":"1.0.0"},"devDependencies":{"esbuild":"1.0.0"}}',
    "package/build/index.mjs": "export const adapterModules = {};",
    "package/build/project.mjs": `
      import { createRequire } from "node:module";
      import { resolve } from "node:path";
      export async function prepareRokuProject(root) {
        try {
          createRequire(resolve(root, "package.json")).resolve("scan-ambient-fixture");
        } catch (error) {
          if (error.code === "MODULE_NOT_FOUND") return { generated: root };
          throw error;
        }
        throw Error("resolved the package from the enclosing checkout");
      }`,
    "bin/pnpm": `#!/usr/bin/env node
      const fs = require("node:fs");
      const { createRequire } = require("node:module");
      const { resolve } = require("node:path");
      if (process.argv[2] !== "install") process.exit(2);
      const requireFromConsumer = createRequire(resolve("package.json"));
      try {
        requireFromConsumer.resolve("scan-ambient-fixture");
        throw Error("resolved the package from the enclosing checkout");
      } catch (error) {
        if (error.code !== "MODULE_NOT_FOUND") throw error;
      }
      fs.cpSync(process.env.SCAN_FIXTURE_RUNTIME, "node_modules/react-native-roku", { recursive: true });
      if (requireFromConsumer("./package.json").dependencies?.["fixture-library"] === "file:./subject.tgz") {
        const json = require("node:child_process").execFileSync("tar", ["-xOzf", "subject.tgz", "package/package.json"]);
        fs.mkdirSync("node_modules/fixture-library", {recursive:true});
        fs.writeFileSync("node_modules/fixture-library/package.json", json);
      }
      fs.appendFileSync(process.env.SCAN_FIXTURE_INSTALLS, process.cwd() + "\\n");`,
  });
  const checkout = join(root, "checkout");
  const work = join(checkout, ".local/library-scan");
  const archive = join(root, "fixture.tgz");
  const installs = join(root, "installs.log");
  const runnerRoot = process.env.RUNNER_TEMP || (process.platform === "win32" ? tmpdir() : "/tmp");
  const runnerTemp = mkdtempSync(join(runnerRoot, "scan-runner-"));
  t.after(() => rmSync(runnerTemp, { recursive: true, force: true }));
  const env = {
    ...process.env,
    PATH: join(root, "bin") + ":" + process.env.PATH,
    TMPDIR: join(checkout, "tmp"),
    RUNNER_TEMP: runnerTemp,
    SCAN_FIXTURE_RUNTIME: join(root, "package"),
    SCAN_FIXTURE_INSTALLS: installs,
  };
  t.after(() => {
    if (existsSync(installs)) {
      for (const consumer of readFileSync(installs, "utf8").trim().split("\n")) {
        const scratch = dirname(consumer.endsWith("/keeper") ? consumer : dirname(consumer));
        if (scratch.split("/").at(-1).startsWith("rnr-library-scan-"))
          rmSync(scratch, { recursive: true, force: true });
      }
    }
    rmSync(root, { recursive: true, force: true });
  });
  mkdirSync(env.TMPDIR);
  chmodSync(join(root, "bin/pnpm"), 0o755);
  mkdirSync(join(checkout, "scripts"));
  for (const script of [
    "library-scan.mjs",
    "library-scan-build.mjs",
    "libraryScan.mjs",
    "hostRender.mjs",
    "renderProcess.mjs",
  ])
    copyFileSync(new URL(script, import.meta.url), join(checkout, "scripts", script));
  mkdirSync(join(checkout, "build"));
  for (const file of ["applicationGlobals.mjs", "rokuGlobals.json", "packageInspection.mjs"])
    copyFileSync(new URL(`../build/${file}`, import.meta.url), join(checkout, "build", file));
  mkdirSync(join(root, "node_modules/@typescript"), { recursive: true });
  symlinkSync(
    fileURLToPath(new URL("../node_modules/@typescript/typescript6", import.meta.url)),
    join(root, "node_modules/@typescript/typescript6"),
    "junction",
  );
  const tar = spawnSync("tar", ["-czf", archive, "-C", root, "package"]);
  assert.equal(tar.status, 0, tar.stderr.toString());

  // Old records came from consumers whose lookup could climb out of the work directory.
  const hash = createHash("sha256").update(readFileSync(archive)).digest("hex");
  const oldRecords = join(work, "records", `${hash.slice(0, 12)}-1.0.0-norender-nodev`);
  const oldRow = join(oldRecords, library + ".json");
  mkdirSync(oldRecords, { recursive: true });
  writeFileSync(oldRow, JSON.stringify({ name: library, class: "fails-other", weight: 1 }));

  function scan(directory, ...flags) {
    const run = spawnSync(
      process.execPath,
      [
        join(checkout, "scripts/library-scan.mjs"),
        `--archive=${archive}`,
        `--only=${library}`,
        `--store=${join(root, "store")}`,
        "--no-render",
        "--min-free-gib=0",
        ...flags,
      ],
      { cwd: checkout, env, encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr || run.stdout);
    const result = JSON.parse(readFileSync(join(directory, "only/results.json"), "utf8"));
    assert.equal(result.results[0].class, "builds-adapted", run.stdout);
  }

  const explicit = join(checkout, "explicit-work");
  scan(explicit, `--work=${explicit}`, "--keep");
  const retained = realpathSync(
    join(explicit, "scratch", readdirSync(join(explicit, "scratch"))[0]),
  );
  assert.ok(existsSync(join(retained, "consumers", library, "scan-build.json")));
  assert.equal(dirname(retained), realpathSync(runnerTemp));
  assert.ok(!existsSync(join(retained, "keeper")));

  scan(work, "--resume", "--keep", "--keep-store");
  const firstInstalls = readFileSync(installs, "utf8");
  const [keeper, consumer] = firstInstalls.trim().split("\n").slice(2);
  assert.equal(dirname(keeper), dirname(dirname(consumer)));
  assert.ok(!keeper.startsWith(realpathSync(root) + "/"), keeper);
  assert.equal(
    realpathSync(join(work, "scratch", readdirSync(join(work, "scratch"))[0])),
    dirname(keeper),
  );
  assert.ok(existsSync(join(keeper, "node_modules/react-native-roku/package.json")));
  assert.ok(existsSync(join(consumer, "scan-build.json")));
  assert.equal(JSON.parse(readFileSync(oldRow, "utf8")).class, "fails-other");

  scan(work, "--resume");
  assert.equal(readFileSync(installs, "utf8"), firstInstalls);
  assert.ok(existsSync(join(consumer, "scan-build.json")));

  const candidate = join(root, "candidate.tgz");
  writeFileSync(
    join(root, "package/package.json"),
    JSON.stringify({ name: library, version: "2.0.0" }),
  );
  assert.equal(spawnSync("tar", ["-czf", candidate, "-C", root, "package/package.json"]).status, 0);
  scan(work, `--library-archive=${candidate}`);
  const local = JSON.parse(readFileSync(join(work, "only/results.json")));
  assert.equal(local.results[0].version, "2.0.0");
  assert.deepEqual(local.meta.libraryArchive, {
    name: library,
    version: "2.0.0",
    sha256: createHash("sha256").update(readFileSync(candidate)).digest("hex"),
  });
  assert.throws(() => scan(work, `--library-archive=${archive}`), /must match --only/);
  assert.throws(() => scan(work, `--library-archive=${candidate}`, "--resume"), /fresh scan/);
  assert.throws(
    () => scan(work, `--library-archive=${candidate}`, "--library-archive=other"),
    /fresh scan/,
  );
});

test("a top-level getEnforcing or requireNativeComponent call is an import-time call", () => {
  const calls = importTimeNativeCalls(
    [
      'import { TurboModuleRegistry } from "react-native";',
      'export default TurboModuleRegistry.getEnforcing("RNFoo");',
      'export const View = requireNativeComponent("RNBar");',
    ].join("\n"),
    "spec.js",
  );
  assert.deepEqual(
    calls.map((call) => [call.kind, call.name, call.guarded, call.strong]),
    [
      ["getEnforcing", "RNFoo", false, true],
      ["requireNativeComponent", "RNBar", false, true],
    ],
  );
  assert.equal(calls[0].line, 2);
});

test("calls inside functions, methods and getters do not run when the module loads", () => {
  const calls = importTimeNativeCalls(
    [
      'export function lazy() { return TurboModuleRegistry.getEnforcing("A"); }',
      'export const arrow = () => requireNativeComponent("B");',
      'class K { m() { return requireNativeModule("C"); } get g() { return requireNativeModule("D"); } }',
      'module.exports = { get X() { return requireNativeComponent("E"); } };',
    ].join("\n"),
  );
  assert.deepEqual(calls, []);
});

test("Babel output, immediately invoked functions and static class fields count", () => {
  const calls = importTimeNativeCalls(
    [
      'var _default = exports.default = (0, _reactNative.requireNativeComponent)("Babel");',
      '(function () { TurboModuleRegistry.getEnforcing("Iife"); })();',
      '(() => { requireNativeModule("Arrow"); })();',
      'class S { static native = requireNativeModule("Static"); }',
    ].join("\n"),
  );
  assert.deepEqual(
    calls.map((call) => call.name),
    ["Babel", "Iife", "Arrow", "Static"],
  );
});

test("a call under try, if, a conditional or && is guarded", () => {
  const calls = importTimeNativeCalls(
    [
      'try { requireNativeModule("T"); } catch {}',
      'if (Platform.OS === "ios") { TurboModuleRegistry.getEnforcing("I"); }',
      'const a = Platform.OS === "ios" ? requireNativeComponent("C") : null;',
      'const b = enabled && requireNativeComponent("L");',
      'const c = requireNativeComponent("Open");',
    ].join("\n"),
  );
  assert.deepEqual(
    calls.map((call) => [call.name, call.guarded]),
    [
      ["T", true],
      ["I", true],
      ["C", true],
      ["L", true],
      ["Open", false],
    ],
  );
});

test("NativeModules calls at load are reported but are not strong evidence", () => {
  const [call] = importTimeNativeCalls("NativeModules.Foo.configure({});");
  assert.equal(call.kind, "nativeModuleCall");
  assert.equal(call.strong, false);
  assert.deepEqual(importTimeNativeCalls("const x = 1;"), []);
});

test("TypeScript and Flow-style annotations still parse", () => {
  const calls = importTimeNativeCalls(
    'export default TurboModuleRegistry.getEnforcing<Spec>("Typed");\nfunction f(a: string): void {}',
    "spec.ts",
  );
  assert.equal(calls[0].name, "Typed");
});

test("inspectPackage finds platform-only files, native names and native code", () => {
  const root = fixture({
    "package.json": JSON.stringify({
      name: "native-lib",
      version: "2.3.4",
      "react-native": "src/index.js",
      peerDependencies: { react: "*" },
    }),
    "native-lib.podspec": "",
    "src/index.js": 'import "./Both";\nimport "./OnlyIos";\nexport const m = NativeModules.RNLib;',
    "src/Both.js": "export {};",
    "src/Both.ios.js": "export {};",
    "src/WebOnly.web.js": "export {};",
    "src/OnlyIos.ios.js": "export {};",
    "src/OnlyIos.android.js": "export {};",
    "src/spec.js":
      'TurboModuleRegistry.getEnforcing<Spec>("RNLibSpec");\nrequireNativeComponent("RNLibView");',
    "src/ignored.test.js": "NativeModules.NotMe;",
    "example/App.js": "NativeModules.AlsoNot;",
  });
  try {
    const found = inspectPackage(root);
    assert.equal(found.version, "2.3.4");
    assert.equal(found.hasNativeCode, true);
    assert.deepEqual(found.platformOnlyFiles, [
      "src/OnlyIos.android.js",
      "src/OnlyIos.ios.js",
      "src/WebOnly.web.js",
    ]);
    assert.equal(found.platformFiles.length, 4);
    assert.deepEqual(found.nativeModules, ["RNLib", "RNLibSpec"]);
    assert.deepEqual(found.nativeComponents, ["RNLibView"]);
    assert.equal(found.reactNativeEntry, true);
    assert.equal(found.browserEntry, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a package of plain JavaScript has no native code and no platform files", () => {
  const root = fixture({
    "package.json": JSON.stringify({
      name: "plain",
      version: "1.0.0",
      main: "index.js",
      browser: "b.js",
    }),
    "index.js": "module.exports = 1;",
  });
  try {
    const found = inspectPackage(root);
    assert.equal(found.hasNativeCode, false);
    assert.deepEqual(found.platformOnlyFiles, []);
    assert.equal(found.browserEntry, true);
    assert.equal(packageHasNativeCode(root), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a codegen or Android build file marks native code", () => {
  const root = fixture({
    "package.json": JSON.stringify({ name: "x", codegenConfig: { name: "X" } }),
  });
  const gradle = fixture({ "package.json": "{}", "android/build.gradle": "" });
  const expo = fixture({ "package.json": "{}", "expo-module.config.json": "{}" });
  try {
    assert.equal(packageHasNativeCode(root), true);
    assert.equal(packageHasNativeCode(gradle), true);
    assert.equal(packageHasNativeCode(expo), true);
  } finally {
    for (const directory of [root, gradle, expo])
      rmSync(directory, { recursive: true, force: true });
  }
});

test("inspectBundledFiles reads each bundled file and names it", () => {
  const root = fixture({
    "a.js": 'requireNativeComponent("A");',
    "b.js": "export {};",
    "c.json": "{}",
  });
  try {
    const found = inspectBundledFiles(
      ["a.js", "b.js", "c.json"].map((name) => ({
        path: join(root, name),
        display: `pkg/${name}`,
      })),
    );
    assert.deepEqual(
      found.map((item) => [item.file, item.name]),
      [["pkg/a.js", "A"]],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const built = (extra = {}) => ({
  adapter: false,
  install: { ok: true },
  build: { ok: true, nativeLibraries: [], ...extra.build },
  inspection: { platformOnlyFiles: [], reactNativeEntry: false, browserEntry: false },
  importTime: [],
  bundledPackage: true,
  ...extra.rest,
});
const failed = (errors, extra = {}) => ({
  ...built(),
  build: { ok: false, error: { message: errors[0], errors: errors.map((text) => ({ text })) } },
  ...extra,
});

test("classification of successful builds", () => {
  assert.equal(classify({ ...built(), adapter: true }).class, "builds-adapted");
  assert.equal(classify(built()).class, "builds-pure-js");
  assert.equal(classify(built()).reasonCode, "pure-js");
  assert.match(
    classify(built({ build: { adaptersUsed: ["react-native", "react-native-screens"] } })).reason,
    /relies on rnr adapters for react-native-screens$/,
  );
  const degraded = classify(built({ build: { nativeLibraries: [{ name: "native-lib" }] } }));
  assert.equal(degraded.class, "builds-degraded");
  assert.match(degraded.reason, /native-lib/);
  assert.equal(classify(built({ rest: { bundledPackage: false } })).reasonCode, "not-bundled");
});

test("a strong, unguarded import-time call fails resolution even though the build passed", () => {
  const strong = {
    kind: "getEnforcing",
    name: "RNFoo",
    file: "foo/src/spec.js",
    guarded: false,
    strong: true,
  };
  const verdict = classify(built({ rest: { importTime: [strong] } }));
  assert.equal(verdict.class, "fails-resolution");
  assert.equal(verdict.reasonCode, "native-at-import");
  assert.match(verdict.reason, /getEnforcing\("RNFoo"\)/);
  const guarded = classify(built({ rest: { importTime: [{ ...strong, guarded: true }] } }));
  assert.equal(guarded.class, "builds-pure-js");
  const weak = classify(
    built({ rest: { importTime: [{ kind: "nativeModuleCall", guarded: false, strong: false }] } }),
  );
  assert.equal(weak.class, "builds-degraded");
});

test("an adapter wins over its own package's native code", () => {
  assert.equal(
    classify({
      ...built({ build: { nativeLibraries: [{ name: "x" }] } }),
      adapter: true,
      importTime: [{ kind: "getEnforcing", strong: true, guarded: false }],
    }).class,
    "builds-adapted",
  );
});

test("classification of failed builds", () => {
  const cases = [
    [
      ['Could not resolve "./Thing"'],
      { inspection: { platformOnlyFiles: ["Thing.ios.js"] } },
      "fails-resolution",
      "platform-files",
    ],
    [['Could not resolve "./Thing"'], {}, "fails-resolution", "unresolved-file"],
    [
      ['Could not resolve "react-native-nitro-modules"'],
      {},
      "fails-resolution",
      "unresolved-module",
    ],
    [
      ['Could not resolve "crypto"', 'Could not resolve "node:http"'],
      {},
      "fails-resolution",
      "node-builtin",
    ],
    [
      [
        "Private React Native import needs an explicit Roku adapter: react-native/Libraries/X (from y)",
      ],
      {},
      "fails-resolution",
      "private-react-native",
    ],
    [
      [
        'react-native-screens/native-stack (from a.js) is part of react-native-screens, which the Roku build replaces with its adapter, and the adapter covers only "react-native-screens" itself.',
      ],
      {},
      "fails-resolution",
      "adapter-subpath",
    ],
    [['Expected "from" but found "{"'], {}, "fails-other", "syntax"],
    [['No matching export in "x.js" for import "Y"'], {}, "fails-other", "missing-export"],
    [
      [
        'No matching export in "node_modules/react-native-roku/src/services/expoCore.ts" for import "Platform"',
      ],
      {},
      "fails-other",
      "adapter-export-missing",
    ],
    [['Could not resolve "lib-under-test"'], {}, "fails-resolution", "package-entry"],
    [["Something unexpected happened somewhere"], {}, "fails-other", "build-error"],
  ];
  for (const [errors, extra, expectedClass, code] of cases) {
    const verdict = classify({ ...failed(errors, extra), name: "lib-under-test" });
    assert.deepEqual([verdict.class, verdict.reasonCode], [expectedClass, code], errors[0]);
  }
});

test("install failures and timeouts are fails-other", () => {
  assert.equal(
    classify({ ...built(), install: { ok: false, error: "ERR_PNPM_NO_MATCHING_VERSION\nno" } })
      .reasonCode,
    "install-failed",
  );
  const timeout = classify({
    ...built(),
    build: { ok: false, error: { timedOut: true, message: "", errors: [] } },
  });
  assert.deepEqual([timeout.class, timeout.reasonCode], ["fails-other", "timeout"]);
});

test("a Node-built-in failure mentions a react-native entry the bundle did not take", () => {
  const verdict = classify(
    failed(['Could not resolve "http"'], {
      inspection: { platformOnlyFiles: [], reactNativeEntry: true, browserEntry: false },
    }),
  );
  assert.match(verdict.reason, /react-native or browser entry/);
});

test("parseBuildErrors keeps esbuild's errors and the unresolved specifiers", () => {
  const parsed = parseBuildErrors({
    message: "outer",
    errors: [
      { text: 'Could not resolve "a"', file: "node_modules/x/i.js", line: 3 },
      { text: "other" },
    ],
  });
  assert.deepEqual(parsed.unresolved, [{ specifier: "a", importer: "node_modules/x/i.js" }]);
  assert.equal(parsed.entries.length, 2);
  assert.deepEqual(parseBuildErrors({ message: "plain" }).entries, [
    { text: "plain", file: null, line: null },
  ]);
});

test("suggested fixes follow the outlook, then the failure", () => {
  const make = (state, reasonCode) => ({ class: state, reasonCode });
  assert.equal(suggestFix(make("builds-pure-js", "pure-js")).fix, "none");
  assert.equal(suggestFix(make("builds-adapted", "adapter")).fix, "none");
  assert.equal(
    suggestFix(make("fails-resolution", "native-at-import"), {
      roku: "none",
      alternative: "Use X.",
    }).fix,
    "no-roku-equivalent",
  );
  assert.equal(
    suggestFix(make("fails-resolution", "native-at-import"), { roku: "adapter" }).fix,
    "adapter-needed",
  );
  assert.equal(
    suggestFix(make("builds-degraded", "native-code-bundled"), { roku: "stub" }).fix,
    "graceful-stub",
  );
  assert.equal(suggestFix(make("builds-degraded", "native-code-bundled")).fix, "graceful-stub");
  assert.equal(
    suggestFix(make("fails-resolution", "native-at-import")).fix,
    "covered-by-fallbacks",
  );
  assert.equal(suggestFix(make("fails-resolution", "platform-files")).fix, "covered-by-fallbacks");
  assert.equal(suggestFix(make("fails-resolution", "unresolved-module")).fix, "investigate");
  assert.equal(suggestFix(make("fails-resolution", "node-builtin")).fix, "build-support");
  assert.equal(suggestFix(make("fails-other", "syntax")).fix, "build-support");
  assert.equal(suggestFix(make("fails-other", "adapter-export-missing")).fix, "adapter-needed");
  assert.equal(suggestFix(make("fails-resolution", "package-entry")).fix, "build-support");
  assert.equal(suggestFix(make("fails-other", "install-failed")).fix, "investigate");
});

test("sanitize removes machine-specific paths and colors", () => {
  const text = sanitize(
    "\x1b[31mfail\x1b[0m in /Users/someone/work/x/.local/library-scan/consumers/a/node_modules/lib/i.js and /Users/someone/other",
    ["/Users/someone/work/x/.local/library-scan/consumers/a"],
  );
  assert.equal(text, "fail in <consumer>/node_modules/lib/i.js and <home>/other");
});

const sample = (name, state, extra = {}) => ({
  name,
  category: "Group",
  tv: 1,
  downloads: 1000,
  class: state,
  reasonCode: state === "builds-pure-js" ? "pure-js" : "native-at-import",
  reason: "because | pipe",
  fix: state.startsWith("builds-p") || state === "builds-adapted" ? "none" : "covered-by-fallbacks",
  fixNote: "",
  ...extra,
});

test("summaries count each class, downloads and reasons", () => {
  const results = [
    sample("a", "builds-pure-js", { downloads: 3_000_000 }),
    sample("b", "builds-adapted"),
    sample("c", "fails-resolution", { downloads: 2_000_000 }),
    sample("d", "builds-degraded"),
  ];
  const summary = summarize(results);
  assert.equal(summary.total, 4);
  assert.deepEqual(Object.keys(summary.counts), classes);
  assert.equal(summary.counts["fails-resolution"], 1);
  assert.equal(summary.downloads["builds-pure-js"], 3_000_000);
  assert.equal(summary.cleanRate, 0.5);
  assert.equal(summary.buildRate, 0.75);
  assert.deepEqual(
    topBlockers(results, 5).map((item) => item.name),
    ["c", "d"],
  );
});

test("comparison lists only libraries whose class or reason changed", () => {
  const before = [
    sample("a", "fails-resolution", { downloads: 5 }),
    sample("b", "builds-pure-js"),
    sample("c", "fails-other"),
  ];
  const after = [
    sample("a", "builds-degraded", { downloads: 5, reasonCode: "native-code-bundled" }),
    sample("b", "builds-pure-js"),
    sample("d", "builds-pure-js"),
  ];
  const comparison = compareResults(before, after);
  assert.deepEqual(
    comparison.changes.map((item) => [item.name, item.from.class, item.to.class]),
    [["a", "fails-resolution", "builds-degraded"]],
  );
  assert.equal(comparison.unchanged, 1);
  assert.equal(comparison.before.total, 2);
});

test("the report has the summary, top blockers, a table with every library and the comparison", () => {
  const results = [
    sample("lib-a", "builds-pure-js", { fixNote: "" }),
    sample("lib-b", "fails-resolution", { downloads: 2_500_000, fixNote: "Use X." }),
  ];
  const comparison = compareResults([sample("lib-b", "fails-other")], results.slice(1));
  const report = renderReport({
    meta: {
      rnr: { version: "1.0.0-test", commit: "0123456789abcdef", archiveSha256: "ab" },
      scannedAt: "2026-11-30",
      node: "24",
      librarySource: { name: "fixture", date: "2026-11-30" },
      libraryCount: 2,
      durationSeconds: 125,
    },
    results,
    comparison,
    comparisonLabels: { beforeLabel: "old", afterLabel: "new" },
  });
  assert.match(report, /^# Library compatibility scan/);
  assert.match(report, /\| `builds-pure-js` \| 1 \| 50\.0% \|/);
  assert.match(report, /\| `fails-resolution` \| 1 \| 50\.0% \| 2\.5M \(100\.0%\) \|/);
  assert.match(report, /## Top blockers by popularity/);
  assert.match(report, /\| 1 \| lib-b \| 2\.5M \| `fails-resolution` \|/);
  assert.match(report, /because \\\| pipe/);
  assert.match(report, /covered by the platform-fallbacks branch: Use X\./);
  assert.match(report, /## Before and after/);
  assert.match(report, /at 012345678/);
  assert.match(report, /Duration 2 min 5 s/);
  assert.equal(
    report,
    renderReport({
      meta: {
        rnr: { version: "1.0.0-test", commit: "0123456789abcdef", archiveSha256: "ab" },
        scannedAt: "2026-11-30",
        node: "24",
        librarySource: { name: "fixture", date: "2026-11-30" },
        libraryCount: 2,
        durationSeconds: 125,
      },
      results,
      comparison,
      comparisonLabels: { beforeLabel: "old", afterLabel: "new" },
    }),
  );
});

// ------------------------------------------------------------- stubs, render and scoring

const okBuild = { ok: true, nativeLibraries: [], adaptersUsed: [] };
const importing = (kind, extra = {}) => ({
  kind,
  name: "RNFoo",
  guarded: false,
  strong: true,
  file: "pkg/index.js",
  ...extra,
});
const withStubs = { nativeModule: true, nativeComponent: true };
const withExpo = { ...withStubs, expoNativeModule: true };

test("the runtime's fallbacks are read from its own files", () => {
  const files = {
    "src/react-native/nativeModules.ts":
      "export function requireNativeComponent(name) { return unknownNativeComponent(name); }\n" +
      "getEnforcing(name) { return own ?? nativeModuleStub(name); }",
    "src/react-native/nativeModuleStubs.ts": "export function nativeModuleStub() {}",
    "src/react-native/nativeComponentFallback.ts": "export function unknownNativeComponent() {}",
  };
  const detected = detectFallbacks((path) => files[path] ?? null);
  assert.deepEqual(detected, {
    ...withStubs,
    expoNativeModule: false,
    nitroHybridObject: false,
  });
  // An older runtime without the stub files has none of them.
  assert.deepEqual(
    detectFallbacks(() => null),
    {
      nativeModule: false,
      nativeComponent: false,
      expoNativeModule: false,
      nitroHybridObject: false,
    },
  );
  // A runtime whose getEnforcing still throws, but whose views fall back, has one of them.
  assert.deepEqual(
    detectFallbacks((path) =>
      path === "src/react-native/nativeModules.ts"
        ? "requireNativeComponent(n) { return unknownNativeComponent(n); }"
        : path === "src/react-native/nativeComponentFallback.ts"
          ? "x"
          : null,
    ),
    {
      nativeModule: false,
      nativeComponent: true,
      expoNativeModule: false,
      nitroHybridObject: false,
    },
  );
});

test("the Expo and Nitro adapters are recognised from their own source", () => {
  const files = {
    "compatibility/registry.json": JSON.stringify({
      modules: {
        "expo-modules-core": { source: "src/services/expoModulesCore.ts" },
        "react-native-nitro-modules": { source: "src/services/nitroModules.ts" },
      },
    }),
    "src/services/expoModulesCore.ts":
      "export function requireNativeModule(name) { return registered.get(name) ?? requireModule(name); }",
    "src/services/expoNativeModules.ts":
      "export function requireModule(name) { return known[name]?.() ?? stubModule(name); }",
    "src/services/nitroModules.ts":
      "export const NitroModules = { createHybridObject(name) { return stubObject(name); } };",
  };
  const detected = detectFallbacks((path) => files[path] ?? null);
  assert.equal(detected.expoNativeModule, true);
  assert.equal(detected.nitroHybridObject, true);
  assert.deepEqual([...stubbedKinds(detected)].sort(), [
    "createHybridObject",
    "requireNativeModule",
  ]);
  // The registry names the adapter's file, so a moved source is still found.
  const moved = {
    ...files,
    "compatibility/registry.json": JSON.stringify({
      modules: { "expo-modules-core": { source: "src/expo/core.ts" } },
    }),
    "src/expo/core.ts": files["src/services/expoModulesCore.ts"],
  };
  assert.equal(detectFallbacks((path) => moved[path] ?? null).expoNativeModule, true);
  assert.equal(detectFallbacks((path) => moved[path] ?? null).nitroHybridObject, false);
  // An adapter whose requireNativeModule has no stub behind it is not a fallback, and a
  // Nitro adapter that only throws is not either.
  const throwing = {
    ...files,
    "src/services/expoNativeModules.ts":
      "export function requireModule(name) { throw Error(name); }",
    "src/services/nitroModules.ts": "createHybridObject(name) { throw Error(name); }",
  };
  const bare = detectFallbacks((path) => throwing[path] ?? null);
  assert.equal(bare.expoNativeModule, false);
  assert.equal(bare.nitroHybridObject, false);
});

test("an import-time call the runtime stubs is a degraded build, not a failure", () => {
  for (const kind of ["getEnforcing", "requireNativeComponent", "codegenNativeComponent"]) {
    const observation = { build: okBuild, importTime: [importing(kind)] };
    assert.equal(classify(observation).class, "fails-resolution", `${kind} without fallbacks`);
    const verdict = classify({ ...observation, fallbacks: withStubs });
    assert.equal(verdict.class, "builds-degraded", kind);
    assert.equal(verdict.reasonCode, "native-stubbed-at-import");
    assert.match(verdict.reason, /stubs it/);
  }
});

test("only the calls the detected fallbacks answer are downgraded", () => {
  assert.deepEqual([...stubbedKinds({ nativeModule: true })], ["getEnforcing"]);
  assert.deepEqual(
    [...stubbedKinds({ nativeComponent: true })],
    ["requireNativeComponent", "codegenNativeComponent"],
  );
  assert.deepEqual([...stubbedKinds({ expoNativeModule: true })], ["requireNativeModule"]);
  assert.deepEqual([...stubbedKinds({ nitroHybridObject: true })], ["createHybridObject"]);
  // Expo's requireNativeModule and Nitro still throw without their adapters.
  for (const kind of ["requireNativeModule", "createHybridObject"])
    assert.equal(
      classify({ build: okBuild, importTime: [importing(kind)], fallbacks: withStubs }).class,
      "fails-resolution",
      kind,
    );
  // With the Expo adapter, requireNativeModule is a degraded build and the render judges it.
  const expo = classify({
    build: okBuild,
    importTime: [importing("requireNativeModule", { name: "ExpoCamera" })],
    fallbacks: withExpo,
  });
  assert.equal(expo.class, "builds-degraded");
  assert.equal(expo.reasonCode, "native-stubbed-at-import");
  assert.equal(
    classify({
      build: okBuild,
      importTime: [importing("createHybridObject")],
      fallbacks: withExpo,
    }).class,
    "fails-resolution",
  );
  // A runtime with stubs for modules only still fails on a native view at import.
  assert.equal(
    classify({
      build: okBuild,
      importTime: [importing("requireNativeComponent")],
      fallbacks: { nativeModule: true, nativeComponent: false },
    }).class,
    "fails-resolution",
  );
  // A stubbed call next to one that still throws is a failure.
  assert.equal(
    classify({
      build: okBuild,
      importTime: [importing("getEnforcing"), importing("requireNativeModule")],
      fallbacks: withStubs,
    }).reasonCode,
    "native-at-import",
  );
  // A guarded call is never a failure and never needs the fallback.
  assert.equal(
    classify({
      build: okBuild,
      importTime: [importing("getEnforcing", { guarded: true })],
      fallbacks: withStubs,
    }).class,
    "builds-pure-js",
  );
});

test("the weight of a library comes from its tv tier unless the entry sets one", () => {
  assert.equal(libraryWeight({ tv: 2 }), 3);
  assert.equal(libraryWeight({ tv: 1 }), 2);
  assert.equal(libraryWeight({ tv: 0 }), 1);
  assert.equal(libraryWeight({}), 1);
  assert.equal(libraryWeight({ tv: 0, weight: 5 }), 5);
  assert.equal(libraryWeight({ tv: 2, weight: 0 }), 0);
});

const entry = (extra) => ({
  name: "lib",
  category: "Test",
  tv: 1,
  downloads: 1000,
  class: "builds-pure-js",
  reasonCode: "pure-js",
  reason: "",
  fix: "none",
  render: { status: "ok", nodes: 3 },
  ...extra,
});

test("outcomes: a clean build that renders works, a failure fails, a stub counts by phone-only", () => {
  const outcome = (extra) => outcomeOf(entry(extra)).outcome;
  assert.equal(outcome({}), "works");
  assert.equal(outcome({ class: "builds-adapted" }), "works");
  assert.equal(outcome({ class: "fails-resolution" }), "fails");
  assert.equal(outcome({ class: "fails-other", render: { status: "skipped" } }), "fails");
  // The build is fine but the app throws or hangs.
  assert.equal(outcome({ render: { status: "throws" } }), "fails");
  assert.equal(outcome({ render: { status: "timeout" } }), "fails");
  assert.equal(outcome({ class: "builds-degraded", render: { status: "throws" } }), "fails");
  // A degraded build that renders: partial in general, a success for a phone-only library.
  assert.equal(outcome({ class: "builds-degraded" }), "partial");
  assert.equal(outcome({ class: "builds-degraded", phoneOnly: true }), "stub-ok");
  assert.equal(outcomeOf(entry({ class: "builds-degraded", phoneOnly: true })).credit, 1);
  assert.equal(outcomeOf(entry({ class: "builds-degraded" })).credit, 0.5);
});

test("a build without a render result is judged by its class and counted as unverified", () => {
  const noRender = outcomeOf(entry({ render: undefined }));
  assert.deepEqual([noRender.outcome, noRender.verified], ["works", false]);
  const skipped = outcomeOf(entry({ render: { status: "skipped" } }));
  assert.deepEqual([skipped.outcome, skipped.verified], ["works", false]);
  assert.equal(outcomeOf(entry({ class: "fails-other", render: undefined })).verified, true);
  assert.equal(headline([entry({ render: undefined })]).unverified, 1);
});

test("the headline is the weighted credit over the weights, with plain counts", () => {
  const results = [
    entry({ name: "a", tv: 2, weight: 3 }), // works, 3 of 3
    entry({ name: "b", tv: 1, weight: 2, class: "builds-degraded" }), // partial, 1 of 2
    entry({ name: "c", tv: 0, weight: 1, class: "builds-degraded", phoneOnly: true }), // 1 of 1
    entry({ name: "d", tv: 2, weight: 3, render: { status: "throws" } }), // 0 of 3
    entry({ name: "e", tv: 1, weight: 2, class: "fails-resolution" }), // 0 of 2
  ];
  const top = headline(results);
  assert.deepEqual(top.counts, { works: 1, "stub-ok": 1, partial: 1, fails: 2 });
  assert.equal(top.weight, 11);
  assert.ok(Math.abs(top.score - 5 / 11) < 1e-9);
  assert.deepEqual([top.phoneOnly, top.phoneOnlyOk], [1, 1]);
  // Results without a stored weight use the tv tier.
  const noWeight = results.map(({ weight, ...rest }) => rest);
  assert.equal(headline(noWeight).weight, 11);
  assert.equal(headline([]).score, 0);
  assert.deepEqual(summarize(results).headline.counts, top.counts);
});

test("render counts include the libraries without a render and the distinct warnings", () => {
  const counts = renderCounts([
    entry({ devWarnings: { count: 2 } }),
    entry({ render: { status: "throws" } }),
    entry({ render: { status: "timeout" } }),
    entry({ render: { status: "skipped" } }),
    entry({ render: undefined }),
  ]);
  assert.deepEqual(counts, { ok: 1, throws: 1, timeout: 1, skipped: 1, notRun: 1, warnings: 2 });
});

test("the render line is the last marker in the output and tolerates noise", () => {
  const line = JSON.stringify({ status: "ok", nodes: 2 });
  assert.deepEqual(parseRenderOutput(`library output\n@@LIBRARY_SCAN_RENDER@@${line}\nmore`), {
    status: "ok",
    nodes: 2,
  });
  assert.equal(parseRenderOutput("no marker"), null);
  assert.equal(parseRenderOutput("@@LIBRARY_SCAN_RENDER@@{broken"), null);
  assert.equal(parseRenderOutput(undefined), null);
});

test("Metro results are added by name and dropped when the library is gone", () => {
  const merged = mergeMetro(
    [entry({ name: "a" }), entry({ name: "b", metro: { class: "builds-pure-js" } })],
    [
      entry({
        name: "a",
        class: "fails-other",
        reasonCode: "syntax",
        reason: "bad",
        render: { status: "skipped" },
      }),
    ],
  );
  assert.deepEqual(merged[0].metro, {
    class: "fails-other",
    reasonCode: "syntax",
    reason: "bad",
    render: "skipped",
  });
  assert.equal(merged[1].metro, undefined);
});

test("comparison reports a render change even when the class is the same", () => {
  const before = [entry({ name: "a" })];
  const after = [entry({ name: "a", render: { status: "throws" } })];
  const comparison = compareResults(before, after);
  assert.equal(comparison.changes.length, 1);
  assert.ok(comparison.after.headline.score < comparison.before.headline.score);
  // Results from before the render step have nothing to compare.
  assert.equal(compareResults([entry({ render: undefined })], after).changes.length, 0);
  const meta = { rnr: { version: "1" }, scannedAt: "2026-01-01" };
  const report = renderReport({
    meta,
    results: after,
    comparison,
    comparisonLabels: { beforeLabel: "x", afterLabel: "y" },
  });
  assert.match(report, /Weighted TV score: 100.0% before, 0.0% after/);
  assert.match(report, /render throws/);
});

test("the report opens with the headline and shows render and Metro beside the class", () => {
  const results = [
    entry({ name: "plain", tv: 2, weight: 3 }),
    entry({
      name: "camera",
      class: "builds-degraded",
      reasonCode: "native-stubbed-at-import",
      reason: "stubbed",
      phoneOnly: true,
      tv: 0,
      weight: 1,
      devWarnings: { count: 2, codes: ["RNR_NATIVE_MODULE_UNAVAILABLE"] },
    }),
    entry({
      name: "broken",
      render: { status: "throws", message: "boom", frame: "at x" },
      metro: {
        class: "builds-pure-js",
        reasonCode: "pure-js",
        reason: "",
        render: "ok",
      },
    }),
  ];
  const report = renderReport({
    meta: {
      rnr: { version: "1", fallbacks: { nativeModule: true, nativeComponent: false } },
      scannedAt: "2026-01-01",
      render: { enabled: true, evaluates: "the output", devWarnings: true },
    },
    results: mergeMetro(
      results,
      results.slice(2).map((item) => ({ ...item, ...item.metro })),
    ),
  });
  assert.ok(report.indexOf("## Headline") < report.indexOf("## Summary"));
  assert.match(report, /\*\*TV score /);
  assert.match(report, /\| `stub-ok` \| 1 \|/);
  assert.match(report, /1 of 1 phone-only libraries stub gracefully/);
  assert.match(report, /### Render on the host runtime/);
  assert.match(report, /throws: boom/);
  assert.match(report, /camera.*\(phone-only\)/);
  assert.match(report, /\(2 warn\)/);
  assert.match(report, /\| Library \| Downloads \| Class \| Render \| Metro \|/);
  assert.match(report, /## Metro, 1 most downloaded/);
  assert.match(report, /native module stub at import yes, native component fallback no/);
  // Without a render step the report stays as before.
  const plain = renderReport({
    meta: { rnr: { version: "1" } },
    results: [entry({ render: undefined })],
  });
  assert.doesNotMatch(plain, /Render on the host runtime/);
  assert.doesNotMatch(plain, /\| Render \|/);
});

test("the library list marks phone-only libraries and gives every tv tier a weight", () => {
  const list = JSON.parse(
    readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        "../compatibility/library-scan/libraries.json",
      ),
      "utf8",
    ),
  );
  const names = new Set(list.libraries.map((item) => item.name));
  assert.equal(names.size, list.libraries.length);
  const phone = list.libraries.filter((item) => item.phoneOnly);
  for (const expected of [
    "expo-camera",
    "expo-haptics",
    "expo-location",
    "react-native-maps",
    "expo-local-authentication",
    "expo-image-picker",
  ])
    assert.ok(
      phone.some((item) => item.name === expected),
      `${expected} is phone-only`,
    );
  // A library TV apps rely on is never marked phone-only.
  for (const item of phone) assert.ok((item.tv ?? 0) <= 1, `${item.name} is tv ${item.tv}`);
  for (const item of list.libraries) assert.ok(libraryWeight(item) > 0, item.name);
});

// The harness is bundled with the scanned runtime's own host test runtime and run under Node's
// permission model, against a hand-made application so that no network or install is needed.
test("the render harness reports ok, throws, timeout and degradation warnings", async () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  // The system temporary folder is a symbolic link on macOS; Node's permission model wants the real path.
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "library-scan-render-")));
  try {
    const harness = join(directory, "harness.mjs");
    await buildRenderHarness(root, harness);
    const draw = `const n = context.scene.create("label"); context.scene.set(n, "text", "hello"); context.scene.insert(context.scene.root, n);`;
    const applications = {
      ok: `if (typeof WebSocket !== "undefined" || "WebSocket" in globalThis)
          throw new Error("The Node renderer exposed the browser WebSocket");
        export function mountApplication(context) { ${draw}
        console.warn("C03_NATIVE_COMPONENT", "A native view"); console.warn("C03_NATIVE_COMPONENT", "A native view");
        console.warn("RNR_NATIVE_MODULE_UNAVAILABLE", "A module"); console.warn("library says hi");
        return { whenCommitted: async () => {}, dispose: async () => {} }; }`,
      importThrows: `throw new Error("Cannot read properties of undefined (reading 'foo')");
        export function mountApplication() {}`,
      renderThrows: `export function mountApplication(context) { ${draw}
        context.onError(new Error("render boom"), "uncaught");
        return { whenCommitted: async () => {}, dispose: async () => {} }; }`,
      // The host ports a Roku has: a bitmap resource port that runs the library's rasteriser and
      // a synchronous in-memory store, so svg, qrcode-svg and mmkv are judged on their own code.
      ports: `export function mountApplication(context) { ${draw}
        const fail = (error) => context.onError(error, "uncaught");
        let rasterised = 0;
        context.textRaster.acquirePixels({ key: "k", width: 2, height: 2, pixels: () => { rasterised++; return new Uint8Array(16); } })
          .then((lease) => { if (!lease.image.uri || rasterised !== 1) fail(new Error("no pixels drawn")); lease.release(); }, fail);
        context.textRaster.acquirePixels({ key: "short", width: 2, height: 2, pixels: new Uint8Array(3) })
          .then(() => fail(new Error("a short bitmap was accepted")), () => {});
        const store = context.services.storage;
        store.sync.write("s", "a", "1").then(() => store.read("s", "a")).then((value) => {
          if (value !== "1" || store.sync.read("s", "a") !== "1" || store.sync.keys("s").join() !== "a") fail(new Error("store lost a value"));
          return store.sync.write("s", "a", null);
        }).then(() => { if (store.sync.read("s", "a") !== null) fail(new Error("store kept a deleted value")); }, fail);
        if (context.services.randomUUID().length !== 36 || context.services.randomBytes(8).length !== 8) fail(new Error("no random"));
        return { whenCommitted: async () => {}, dispose: async () => {} }; }`,
      empty: `export function mountApplication() { return { whenCommitted: async () => {}, dispose: async () => {} }; }`,
      never: `export function mountApplication() { return { whenCommitted: () => new Promise(() => {}), dispose: async () => {} }; }`,
      spins: `export function mountApplication() { for (;;); }`,
    };
    const run = (name, extra = []) => {
      const file = join(directory, `${name}.mjs`);
      writeFileSync(file, applications[name]);
      const child = spawnSync(
        process.execPath,
        [
          "--permission",
          `--allow-fs-read=${directory}`,
          harness,
          `--application=${file}`,
          ...extra,
        ],
        {
          encoding: "utf8",
          timeout: 15_000,
          killSignal: "SIGKILL",
          env: { PATH: process.env.PATH },
        },
      );
      if (process.env.DEBUG_SCAN) console.error(child.stdout, child.stderr);
      return { child, report: parseRenderOutput(child.stdout) };
    };
    const ok = run("ok").report;
    assert.equal(ok.status, "ok");
    assert.ok(ok.nodes >= 1 && ok.appText);
    // Two warnings of the same kind and message are one; other console.warn calls are not counted.
    assert.equal(ok.warningCount, 2);
    assert.deepEqual(ok.warnings.map((item) => item.code).sort(), [
      "C03_NATIVE_COMPONENT",
      "RNR_NATIVE_MODULE_UNAVAILABLE",
    ]);
    const ports = run("ports").report;
    assert.equal(ports.status, "ok", JSON.stringify(ports.error));
    const thrown = run("importThrows").report;
    assert.equal(thrown.status, "throws");
    assert.match(thrown.error.message, /reading 'foo'/);
    assert.match(thrown.error.frame, /^at /);
    const render = run("renderThrows").report;
    assert.equal(render.status, "throws");
    assert.match(render.error.message, /render boom/);
    const empty = run("empty").report;
    assert.equal(empty.status, "throws");
    assert.match(empty.error.message, /no native node/);
    assert.equal(run("never", ["--commit-ms=300"]).report.status, "timeout");
    writeFileSync(join(directory, "spins.mjs"), applications.spins);
    // A process that never yields is killed by the caller's limit and prints nothing.
    const spun = spawnSync(
      process.execPath,
      [
        "--permission",
        `--allow-fs-read=${directory}`,
        harness,
        `--application=${join(directory, "spins.mjs")}`,
      ],
      { encoding: "utf8", timeout: 1500, killSignal: "SIGKILL", env: { PATH: process.env.PATH } },
    );
    assert.equal(parseRenderOutput(spun.stdout), null);
    assert.ok(spun.error?.code === "ETIMEDOUT" || spun.signal === "SIGKILL");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("bounded native implementations keep the historical class and describe supported and missing operations", () => {
  const registry = JSON.parse(readFileSync(new URL("../legacy/registry.json", import.meta.url)));
  for (const entry of Object.values(registry.nativeLibrarySupport)) {
    assert.ok(readFileSync(new URL("../" + entry.source, import.meta.url)).length);
    assert.ok(entry.supported && entry.limitations);
  }
  const original = {
    name: "expo-av",
    build: { ok: true, nativeLibraries: [{ name: "expo-av" }] },
    importTime: [{ kind: "requireNativeModule", name: "ExponentAV", strong: true, guarded: false }],
    fallbacks: { expoNativeModule: true },
  };
  const before = classify(original);
  const after = classify({
    ...original,
    nativeLibrarySupport: registry.nativeLibrarySupport["expo-av"],
  });
  assert.equal(before.class, "builds-degraded");
  assert.equal(before.class, after.class);
  assert.equal(before.reasonCode, "native-stubbed-at-import");
  assert.equal(after.reasonCode, "native-partially-adapted");
  assert.match(after.reason, /plays Sound and Video/);
  assert.match(suggestFix(after, { roku: "adapter" }).note, /recording and input selection/);
  assert.equal(
    classify({
      ...original,
      nativeLibrarySupport: registry.nativeLibrarySupport["expo-av"],
      fallbacks: {},
    }).class,
    "fails-resolution",
  );
  assert.equal(
    classify({
      ...original,
      nativeLibrarySupport: registry.nativeLibrarySupport["expo-av"],
      install: { ok: false, error: "offline" },
    }).class,
    "fails-other",
  );
});

test("registered views and modules use the installed library without hiding unrelated native lookups", () => {
  const sample = built({
    build: {
      registrations: { video: { modules: ["Manager"], views: ["VideoSurface"], overlays: [] } },
    },
    rest: {
      name: "video",
      importTime: [
        { kind: "getEnforcing", name: "Manager", strong: true },
        { kind: "requireNativeComponent", name: "VideoSurface", strong: true },
      ],
    },
  });
  assert.equal(classify(sample).reasonCode, "native-registration");
  assert.equal(classify({ ...sample, bundledPackage: false }).reasonCode, "not-bundled");
  sample.importTime.push({ kind: "codegenNativeComponent", name: "Manager", strong: true });
  assert.equal(classify(sample).reasonCode, "native-at-import");
});

test("operation probes distinguish a visible screen, a failed operation and a leaked root", async (t) => {
  const root = resolve(import.meta.dirname, "..");
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "rnr-operations-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const harness = join(dir, "harness.mjs");
  await buildRenderHarness(root, harness, undefined, "zustand");
  const { renderApplication } = await import("./hostRender.mjs");
  function exercise(change, cleanup) {
    const application = join(dir, "app.mjs");
    writeFileSync(
      application,
      `
    export function mountApplication({scene}) {
      const n=scene.create("label");
      scene.set(n,"text","Ready");
      scene.insert(scene.root,n);
      let fn, value;
      globalThis.__rokuLibraryProbe.store={
        subscribe(cb){fn=cb;return ()=>{fn=null}},
        setState(next){${change}},
        getState(){return value}
      };
      return {whenCommitted:async()=>{}, dispose:async()=>{${cleanup}}};
    }`,
    );
    return renderApplication(dir, { application, harness }, [dir], 10000);
  }
  const update = "value=next; fn?.(next);";
  const cleanup = "scene.remove(scene.root,n);";
  const ok = exercise(update, cleanup);
  assert.equal(ok.status, "ok");
  assert.equal(ok.operation.status, "passed", JSON.stringify(ok));
  assert.deepEqual(ok.operation.steps, ["subscribe", "update", "unsubscribe"]);
  const failed = exercise("throw Error('broken update')", cleanup);
  assert.equal(failed.status, "ok");
  assert.equal(failed.operation.stage, "update");
  assert.equal(failed.operation.status, "failed");
  assert.equal(failed.operation.cleanup, "passed");
  const leaked = exercise(update, "");
  assert.equal(leaked.operation.status, "failed");
  assert.equal(leaked.operation.stage, "dispose");
});

test("a companion scan fails closed on unknown control failures and mismatched inputs", async () => {
  const { issuesFor } = await import("./libraryOperations.mjs");
  const pair = {
    receipt: { name: "@react-native-roku/adapters" },
    pins: { "react-native-video": "6.20.0" },
  };
  const control = {
    operation: {
      stage: "native view",
      status: "failed",
      message: "Missing RCTVideo surface",
      cleanup: "passed",
    },
    version: "6.20.0",
    provider: null,
    render: { status: "ok" },
    bundle: {},
    name: "react-native-video",
    audit: { violations: [] },
    selectedFiles: ["react-native-video/src/Video.tsx"],
  };
  const row = {
    ...control,
    control,
    provider: pair.receipt.name,
    operation: { status: "passed", cleanup: "passed", stage: "end event" },
  };
  assert.deepEqual(issuesFor(row, pair), []);
  assert.ok(issuesFor({ ...row, control: undefined }, pair).length);
  const wrongControl = { ...control, name: "zustand", operation: row.operation };
  assert.deepEqual(issuesFor({ ...row, control: wrongControl }, pair), ["unmatched libraries"]);
  assert.ok(issuesFor({ ...row, audit: { violations: ["unexpected API"] } }, pair).length);
  assert.ok(issuesFor({ ...row, provider: null }, pair).length);
  assert.ok(issuesFor({ ...row, version: "6.21.0" }, pair).length);
  assert.ok(
    issuesFor(
      { ...row, control: { ...control, operation: { ...control.operation, message: "broken" } } },
      pair,
    ).length,
  );
  const results = [row];
  const meta = { operations: true, complete: true, rnr: { version: "test" }, pair: pair.receipt };
  const md = renderReport({ meta, results });
  assert.match(md, /First draw/);
  assert.match(md, /Control/);
  assert.match(md, /expected results/);
  assert.doesNotMatch(md, /TV score/);
});

test("paired scans reject changed bytes before inspecting or executing an archive", async (t) => {
  const { readPair } = await import("./libraryOperations.mjs");
  const dir = mkdtempSync(join(tmpdir(), "scan-pair-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const version = "0.0.0-local.h0123456789abcdef0123";
  const receipt = { version, rendererIntegrity: "wrong", companionIntegrity: "wrong" };
  const save = () => writeFileSync(join(dir, "verified.json"), JSON.stringify(receipt));
  writeFileSync(join(dir, "renderer.tgz"), "renderer");
  writeFileSync(join(dir, "adapters.tgz"), "adapters");
  save();
  assert.throws(() => readPair(dir), /Renderer integrity mismatch/);
  receipt.rendererIntegrity = "sha512-" + createHash("sha512").update("renderer").digest("base64");
  save();
  assert.throws(() => readPair(dir), /Companion integrity mismatch/);
});

test("paired scans bind host evidence to the clean renderer commit", async (t) => {
  const { readPair } = await import("./libraryOperations.mjs");
  const dir = mkdtempSync(join(tmpdir(), "pair-provenance-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "package"));
  const renderer = { name: "react-native-roku", version: "0.88.4-rc.1" };
  const receipt = {
    name: "@react-native-roku/adapters",
    version: "0.0.0-local.h0123456789abcdef0123",
    commit: "a".repeat(40),
    hosts: ["rn", "tv", "video-only rn"],
  };
  receipt.trustedLibraries = [receipt.name + "@" + receipt.version];
  const pack = (file, pkg) => {
    writeFileSync(join(dir, "package/package.json"), JSON.stringify(pkg));
    const result = spawnSync("tar", ["-czf", file, "package"], { cwd: dir });
    assert.equal(result.status, 0);
    return (
      "sha512-" +
      createHash("sha512")
        .update(readFileSync(join(dir, file)))
        .digest("base64")
    );
  };
  receipt.companionIntegrity = pack("adapters.tgz", {
    name: receipt.name,
    version: receipt.version,
    private: true,
    peerDependencies: {
      "react-native-roku": renderer.version,
      "react-native-video": "6.20.0",
      "@react-native-async-storage/async-storage": "2.2.0",
    },
  });
  const write = (clean) => {
    writeFileSync(
      join(dir, "package/provenance.json"),
      JSON.stringify({
        ...renderer,
        schema: "react-native-roku-provenance/v1",
        clean,
        commit: "a".repeat(40),
      }),
    );
    receipt.rendererIntegrity = pack("renderer.tgz", renderer);
    writeFileSync(join(dir, "verified.json"), JSON.stringify(receipt));
  };
  write(false);
  assert.throws(() => readPair(dir), /clean renderer/);
  write(true);
  assert.equal(readPair(dir).receipt.commit, receipt.commit);
  receipt.commit = "b".repeat(40);
  write(true);
  assert.throws(() => readPair(dir), /Renderer commit mismatch/);
  receipt.commit = "a".repeat(40);
  receipt.hosts.pop();
  write(true);
  assert.throws(() => readPair(dir), /Missing check for video-only rn/);
});
