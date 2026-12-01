import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  classes,
  classify,
  compareResults,
  importTimeNativeCalls,
  inspectBundledFiles,
  inspectPackage,
  packageHasNativeCode,
  parseBuildErrors,
  renderReport,
  sanitize,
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
    "\x1b[31mfail\x1b[0m in /Users/someone/repos/x/.local/library-scan/consumers/a/node_modules/lib/i.js and /Users/someone/other",
    ["/Users/someone/repos/x/.local/library-scan/consumers/a"],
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
