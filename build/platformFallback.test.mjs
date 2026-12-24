import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { rokuPlugin } from "./esbuild.mjs";
import {
  appFallbackPlatforms,
  bareImportBases,
  createFallbackReporter,
  readPlatformFallback,
  resolveFallbackSource,
} from "./platformFallback.mjs";

/** A consumer with libraries as they ship on npm: platform files and no Roku files. */
function fixture(files) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-fallback-"));
  for (const [path, contents] of Object.entries({
    "package.json": '{"name":"consumer","type":"module"}',
    // Ships only Foo.ios.js + Foo.android.js.
    "node_modules/ios-android-only/package.json": '{"name":"ios-android-only","main":"index.js"}',
    "node_modules/ios-android-only/index.js":
      'export {default as Foo} from "./Foo"; export {default as Bar} from "./Bar";',
    "node_modules/ios-android-only/Foo.ios.js": 'export default "ios-foo";',
    "node_modules/ios-android-only/Foo.android.js": 'export default "android-foo";',
    "node_modules/ios-android-only/Bar.ios.js": 'export default "ios-bar";',
    // Ships Foo.js + Foo.android.js: the plain file must win.
    "node_modules/plain-and-android/package.json": '{"name":"plain-and-android","main":"index.js"}',
    "node_modules/plain-and-android/index.js": 'export {default as Foo} from "./Foo";',
    "node_modules/plain-and-android/Foo.js": 'export default "plain-foo";',
    "node_modules/plain-and-android/Foo.android.js": 'export default "android-foo";',
    // The entry itself, and a directory index, exist only for Android.
    "node_modules/android-entry/package.json": '{"name":"android-entry","main":"src/index"}',
    "node_modules/android-entry/src/index.android.js":
      'export {default as Part} from "./part"; export default "android-entry";',
    "node_modules/android-entry/src/part/index.android.js": 'export default "android-part";',
    "node_modules/ios-subpath/package.json": '{"name":"ios-subpath"}',
    "node_modules/ios-subpath/lib/thing.ios.js": 'export default "ios-thing";',
    ...files,
  })) {
    const target = resolve(root, path);
    mkdirSync(resolve(target, ".."), { recursive: true });
    writeFileSync(target, contents);
  }
  return root;
}
async function bundle(root, contents) {
  writeFileSync(resolve(root, "entry.js"), contents);
  const result = await build({
    entryPoints: [resolve(root, "entry.js")],
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    plugins: [rokuPlugin({ root })],
    logLevel: "silent",
  });
  return { text: result.outputFiles[0].text, warnings: result.warnings.map((w) => w.text) };
}
const withRoot = (files, run) => async () => {
  const root = fixture(files);
  try {
    await run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test(
  "a library with only .ios and .android files builds, using android first, with one warning",
  withRoot({}, async (root) => {
    const { text, warnings } = await bundle(
      root,
      'import {Foo, Bar} from "ios-android-only"; console.log(Foo, Bar);',
    );
    assert.match(text, /android-foo/);
    assert.doesNotMatch(text, /ios-foo/);
    // Bar ships only .ios, so ios is used.
    assert.match(text, /ios-bar/);
    // Two fallbacks in one package, one warning, naming the file.
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /ios-android-only: "\.\/Foo" has no Roku, native or plain file/);
    assert.match(warnings[0], /node_modules\/ios-android-only\/Foo\.android\.js/);
    assert.match(warnings[0], /"platformFallback"/);
  }),
);

test(
  "a plain file beats .android, and nothing is reported",
  withRoot({}, async (root) => {
    const { text, warnings } = await bundle(
      root,
      'import {Foo} from "plain-and-android"; console.log(Foo);',
    );
    assert.match(text, /plain-foo/);
    assert.doesNotMatch(text, /android-foo/);
    assert.deepEqual(warnings, []);
  }),
);

test(
  "a package entry named without an extension and a directory index fall back too",
  withRoot({}, async (root) => {
    const { text, warnings } = await bundle(
      root,
      'import Entry, {Part} from "android-entry"; import thing from "ios-subpath/lib/thing"; console.log(Entry, Part, thing);',
    );
    assert.match(text, /android-entry/);
    assert.match(text, /android-part/);
    assert.match(text, /ios-thing/);
    assert.equal(warnings.length, 2);
  }),
);

test(
  "files that already have a Roku, native or plain variant resolve as before",
  withRoot(
    {
      "src/Widget.roku.js": 'export default "roku-widget";',
      "src/Widget.android.js": 'export default "android-widget";',
      "src/Plain.js": 'export default "plain";',
      "src/Plain.android.js": 'export default "android-plain";',
      "src/Tv.tv.js": 'export default "tv-widget";',
      "src/Tv.android.js": 'export default "android-tv";',
    },
    async (root) => {
      const { text, warnings } = await bundle(
        root,
        'import a from "./src/Widget"; import b from "./src/Plain"; import c from "./src/Tv"; console.log(a, b, c);',
      );
      assert.match(text, /roku-widget/);
      assert.match(text, /"plain"/);
      assert.match(text, /tv-widget/);
      assert.doesNotMatch(text, /android-/);
      assert.deepEqual(warnings, []);
    },
  ),
);

test(
  "a .native file is used when nothing else exists, without a fallback warning",
  withRoot(
    {
      "src/Only.native.js": 'export default "native-only";',
      "src/Only.android.js": 'export default "android-only";',
    },
    async (root) => {
      const { text, warnings } = await bundle(root, 'import a from "./src/Only"; console.log(a);');
      assert.match(text, /native-only/);
      assert.doesNotMatch(text, /android-only/);
      assert.deepEqual(warnings, []);
    },
  ),
);

test(
  "roku.config.json chooses the order or turns the fallback off",
  withRoot(
    {
      "src/Both.ios.js": 'export default "ios-both";',
      "src/Both.android.js": 'export default "android-both";',
    },
    async (root) => {
      const entry = 'import a from "./src/Both"; console.log(a);';
      writeFileSync(resolve(root, "roku.config.json"), '{"platformFallback":["ios","android"]}');
      assert.match((await bundle(root, entry)).text, /ios-both/);
      writeFileSync(resolve(root, "roku.config.json"), '{"platformFallback":["ios"]}');
      assert.doesNotMatch((await bundle(root, entry)).text, /android-both/);
      writeFileSync(resolve(root, "roku.config.json"), '{"platformFallback":false}');
      await assert.rejects(bundle(root, entry), /Could not resolve "\.\/src\/Both"/);
      // The app can always override with its own file.
      writeFileSync(resolve(root, "src/Both.roku.js"), 'export default "roku-both";');
      assert.match((await bundle(root, entry)).text, /roku-both/);
    },
  ),
);

test(
  "a module that exists nowhere is still an ordinary resolution error",
  withRoot({}, async (root) => {
    await assert.rejects(bundle(root, 'import "./missing";'), /Could not resolve "\.\/missing"/);
    await assert.rejects(bundle(root, 'import "no-such-package";'), /Could not resolve/);
  }),
);

test("platformFallback validation, helpers and the reporter", () => {
  assert.deepEqual(readPlatformFallback(undefined), ["android", "ios"]);
  assert.deepEqual(readPlatformFallback(false), []);
  assert.deepEqual(readPlatformFallback(["ios"]), ["ios"]);
  for (const bad of [true, "android", ["web"], ["ios", "ios"], {}])
    assert.throws(() => readPlatformFallback(bad), /"platformFallback" must be false/);
  assert.deepEqual(appFallbackPlatforms(tmpdir()), ["android", "ios"]);
  const root = fixture({});
  try {
    assert.equal(
      resolveFallbackSource(resolve(root, "node_modules/ios-android-only/Foo"), ["android", "ios"]),
      resolve(root, "node_modules/ios-android-only/Foo.android.js"),
    );
    assert.equal(
      resolveFallbackSource(resolve(root, "node_modules/ios-android-only/Foo"), []),
      null,
    );
    assert.deepEqual(bareImportBases("android-entry", root), [
      resolve(root, "node_modules/android-entry/src/index"),
      resolve(root, "node_modules/android-entry/index"),
    ]);
    assert.deepEqual(bareImportBases("ios-subpath/lib/thing", root), [
      resolve(root, "node_modules/ios-subpath/lib/thing"),
    ]);
    assert.deepEqual(bareImportBases("nope", root), []);
    const reporter = createFallbackReporter(root);
    const file = resolve(root, "node_modules/ios-android-only/Foo.android.js");
    assert.match(reporter.report(file, "./Foo", resolve(root, "x.js")), /Foo\.android\.js/);
    assert.equal(reporter.report(file, "./Foo", resolve(root, "x.js")), undefined);
    reporter.reset();
    assert.ok(reporter.report(file, "./Foo", resolve(root, "x.js")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test(
  "Metro falls back to android, then ios, only after Roku resolution fails",
  withRoot({}, async (root) => {
    const { createRequire } = await import("node:module");
    const { existsSync } = await import("node:fs");
    const { withRoku } = createRequire(import.meta.url)("./metro.cjs");
    const attempts = [];
    // Metro's own order for a file: .<platform>, .native, plain.
    const metro = (context, name, platform) => {
      attempts.push(platform);
      const base = resolve(context.originModulePath, "..", name);
      for (const suffix of [`.${platform}.js`, ".native.js", ".js"])
        if (existsSync(base + suffix)) return { type: "sourceFile", filePath: base + suffix };
      throw new Error(`Unable to resolve ${name}`);
    };
    const warn = [];
    const original = console.warn;
    console.warn = (...args) => warn.push(args.join(" "));
    try {
      const resolveRequest = (config) => config.resolver.resolveRequest;
      const lib = resolve(root, "node_modules/ios-android-only/index.js");
      const config = withRoku({ projectRoot: root, resolver: {} }, { root });
      const context = { originModulePath: lib, resolveRequest: metro };
      assert.equal(
        resolveRequest(config)(context, "./Foo", "roku").filePath,
        resolve(root, "node_modules/ios-android-only/Foo.android.js"),
      );
      assert.equal(
        resolveRequest(config)(context, "./Bar", "roku").filePath,
        resolve(root, "node_modules/ios-android-only/Bar.ios.js"),
      );
      // One warning for the package, naming the file.
      assert.equal(warn.length, 1);
      assert.match(warn[0], /Foo\.android\.js/);
      // Plain wins and no fallback is attempted.
      attempts.length = 0;
      const plain = {
        originModulePath: resolve(root, "node_modules/plain-and-android/index.js"),
        resolveRequest: metro,
      };
      assert.equal(
        resolveRequest(config)(plain, "./Foo", "roku").filePath,
        resolve(root, "node_modules/plain-and-android/Foo.js"),
      );
      // (Roku's own source-variant lookup finds the plain file before Metro is asked.)
      assert.deepEqual(attempts, []);
      // Other platforms are untouched, and a module that exists nowhere still fails.
      assert.throws(
        () => resolveRequest(config)(context, "./Missing", "roku"),
        /Unable to resolve/,
      );
      attempts.length = 0;
      assert.throws(
        () => resolveRequest(config)(context, "./Missing", "android"),
        /Unable to resolve/,
      );
      assert.deepEqual(attempts, ["android"]);
      // Opt out.
      writeFileSync(resolve(root, "roku.config.json"), '{"platformFallback":false}');
      const off = withRoku({ projectRoot: root, resolver: {} }, { root });
      assert.throws(() => resolveRequest(off)(context, "./Foo", "roku"), /Unable to resolve/);
      // An app's own resolver is the one that is asked.
      writeFileSync(resolve(root, "roku.config.json"), '{"platformFallback":["ios"]}');
      const own = [];
      const custom = withRoku(
        {
          projectRoot: root,
          resolver: {
            resolveRequest: (ctx, name, platform) => (
              own.push(platform),
              metro(ctx, name, platform)
            ),
          },
        },
        { root },
      );
      assert.equal(
        resolveRequest(custom)({ ...context, resolveRequest: undefined }, "./Foo", "roku").filePath,
        resolve(root, "node_modules/ios-android-only/Foo.ios.js"),
      );
      assert.deepEqual(own, ["roku", "ios"]);
    } finally {
      console.warn = original;
    }
  }),
);

test("roku.config.json accepts and validates platformFallback", async () => {
  const { readRokuConfig, rokuConfigKeys, rokuConfigWarnings } = await import("./project.mjs");
  const root = mkdtempSync(resolve(tmpdir(), "roku-fallback-config-"));
  try {
    writeFileSync(resolve(root, "App.tsx"), "export default 1;");
    const config = (platformFallback) =>
      writeFileSync(
        resolve(root, "roku.config.json"),
        JSON.stringify({ name: "App", entry: "App.tsx", platformFallback }),
      );
    assert.ok(rokuConfigKeys.includes("platformFallback"));
    for (const good of [false, ["ios"], ["ios", "android"]]) {
      config(good);
      assert.deepEqual(readRokuConfig(root).platformFallback, good);
      assert.deepEqual(rokuConfigWarnings(root), []);
    }
    config(true);
    assert.throws(() => readRokuConfig(root), /"platformFallback" must be false/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test(
  "each bundler applies app and dependency source preferences independently",
  withRoot(
    {
      "src/keys.js": 'export default "web-app";',
      "src/keys.android.js": 'export default "remote-app";',
      "node_modules/plain-and-android/Foo.native.js": 'export default "native-dependency";',
    },
    async (root) => {
      const { createRequire } = await import("node:module");
      const { withRoku } = createRequire(import.meta.url)("./metro.cjs");
      const prefer = ["roku", "tv", "native", "android", "default"];
      for (const [order, app, pkg] of [
        [{}, "web-app", "plain-foo"],
        [{ app: prefer }, "remote-app", "plain-foo"],
        [{ dependencies: prefer }, "web-app", "native-dependency"],
        [{ app: prefer, dependencies: prefer }, "remote-app", "native-dependency"],
      ]) {
        writeFileSync(
          resolve(root, "roku.config.json"),
          JSON.stringify({ platformFileOrder: order }),
        );
        const { text } = await bundle(
          root,
          'import k from "./src/keys"; import {Foo} from "plain-and-android"; console.log(k,Foo);',
        );
        assert.ok(text.includes(app) && text.includes(pkg));
        const metro = withRoku({ projectRoot: root }).resolver.resolveRequest;
        for (const [originModulePath, specifier, file] of [
          [
            resolve(root, "entry.js"),
            "./src/keys",
            app === "web-app" ? "keys.js" : "keys.android.js",
          ],
          [
            resolve(root, "node_modules/plain-and-android/index.js"),
            "./Foo",
            pkg === "plain-foo" ? "Foo.js" : "Foo.native.js",
          ],
        ])
          assert.ok(metro({ originModulePath }, specifier, "roku").filePath.endsWith("/" + file));
      }
    },
  ),
);

test(
  "each bundler resolves a dependency's browser-only React Native leaf to a native sibling",
  withRoot(
    {
      "node_modules/browser-control/package.json": '{"name":"browser-control","main":"index.js"}',
      "node_modules/browser-control/index.js": 'export {default as Control} from "./Control";',
      "node_modules/browser-control/Control.js":
        'import { unstable_createElement as makeElement } from "react-native"; export default () => makeElement("input", {});',
      "node_modules/browser-control/Control.android.js": 'export default "native-control";',
      "node_modules/browser-control/Control.ios.js": 'export default "ios-control";',
    },
    async (root) => {
      const { createRequire } = await import("node:module");
      const { withRoku } = createRequire(import.meta.url)("./metro.cjs");
      const originModulePath = resolve(root, "node_modules/browser-control/index.js");
      for (const [fallback, expected] of [
        [undefined, "android"],
        [["ios"], "ios"],
        [false, null],
      ]) {
        writeFileSync(
          resolve(root, "roku.config.json"),
          JSON.stringify({ platformFallback: fallback }),
        );
        const metro = withRoku({ projectRoot: root }).resolver.resolveRequest;
        const selected = metro({ originModulePath }, "./Control", "roku");
        assert.ok(selected.filePath.endsWith(expected ? `/Control.${expected}.js` : "/Control.js"));
        const bundled = bundle(
          root,
          'import {Control} from "browser-control"; console.log(Control);',
        );
        if (expected) {
          const { text, warnings } = await bundled;
          assert.match(text, expected === "ios" ? /ios-control/ : /native-control/);
          assert.equal(
            warnings.filter((line) => line.includes("browser-only React Native API")).length,
            1,
          );
        } else {
          await assert.rejects(bundled, /No matching export.*unstable_createElement/);
        }
      }
    },
  ),
);

test("platformFileOrder rejects malformed scopes, unknown or duplicate variants, and loss of Roku precedence", async () => {
  const { readPlatformFileOrder } = await import("./resolution.mjs");
  for (const bad of [
    null,
    [],
    true,
    { apps: [] },
    { app: ["android", "default"] },
    { app: ["roku", "tv", "native"] },
    { app: ["roku", "tv", "default", "window"] },
    { dependencies: ["roku", "tv", "native", "native", "default"] },
  ])
    assert.throws(() => readPlatformFileOrder(bad), /platformFileOrder/);
});

test(
  "Roku takes a native sibling when an application import resolves to a DOM component",
  withRoot(
    {
      "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
      "src/Splash.tsx":
        'export default function Splash() { return <div className="web-splash" />; }',
      "src/Splash.native.tsx": 'export default function Splash() { return "native-splash"; }',
      "src/Portable.js": 'export default "portable-original";',
      "src/Portable.native.js": 'export default "portable-native";',
    },
    async (root) => {
      const { text } = await bundle(
        root,
        'import alias from "@/Splash"; import relative from "./src/Splash"; import portable from "@/Portable"; console.log(alias, relative, portable);',
      );
      assert.match(text, /native-splash/);
      assert.doesNotMatch(text, /web-splash/);
      assert.match(text, /portable-original/);
      assert.doesNotMatch(text, /portable-native/);
    },
  ),
);

test(
  "both bundlers use the native sibling of a dependency importing a web renderer subpath",
  withRoot(
    {
      "node_modules/control/package.json": '{"name":"control","main":"index.js"}',
      "node_modules/control/index.js": 'export {default as Control} from "./style";',
      "node_modules/control/style.js":
        'import * as dom from "react-native-web/dist/styles.js"; export default dom.create();',
      "node_modules/control/style.native.js": 'export default "native-style";',
      "node_modules/control/portable.ts":
        'import type {Style} from "react-native-web/dist/styles.js"; export const color: Style = {};',
      "node_modules/control/portable.native.ts": 'export const color = "native";',
    },
    async (root) => {
      const { createRequire } = await import("node:module");
      const { withRoku } = createRequire(import.meta.url)("./metro.cjs");
      const originModulePath = resolve(root, "node_modules/control/index.js");
      const metro = withRoku({ projectRoot: root }).resolver.resolveRequest;
      assert.ok(
        metro({ originModulePath }, "./style", "roku").filePath.endsWith("/style.native.js"),
      );
      assert.ok(
        metro({ originModulePath }, "./portable", "roku").filePath.endsWith("/portable.ts"),
      );
      const { text } = await bundle(root, 'import {Control} from "control"; console.log(Control);');
      assert.match(text, /native-style/);
      writeFileSync(
        resolve(root, "roku.config.json"),
        JSON.stringify({ platformFileOrder: { dependencies: ["roku", "tv", "default"] } }),
      );
      const configured = withRoku({ projectRoot: root }).resolver.resolveRequest;
      assert.ok(configured({ originModulePath }, "./style", "roku").filePath.endsWith("/style.js"));
    },
  ),
);
