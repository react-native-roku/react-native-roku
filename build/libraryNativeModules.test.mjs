import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { rokuPlugin } from "./esbuild.mjs";
import { checkLibrary, renderLibraryCheck } from "./checkLibrary.mjs";
import { ensureAppLinks } from "../scripts/lab/app.mjs";
import {
  libraryNativeModules,
  nativeComponentRegistrations,
  nativeModuleRegistrations,
  nativeModulesMessage,
  packageNameOf,
  suppliesImport,
} from "./libraryNativeModules.mjs";
import { prepareRokuProject } from "./project.mjs";
import { resolveRokuRelative } from "./resolution.mjs";
import { findNativeLibraries } from "./nativeLibraries.mjs";

const require = createRequire(import.meta.url);
const { withRoku } = require("./metro.cjs");
const storage = "@react-native-async-storage/async-storage";

/** A temporary app. `files` are paths in the app; the directory is removed after the test. */
function app(t, files, dependencies = {}) {
  const root = realpathSync(mkdtempSync(resolve(tmpdir(), "rnr-library-native-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const all = {
    "package.json": JSON.stringify({ name: "app", private: true, dependencies }),
    ...files,
  };
  for (const [path, contents] of Object.entries(all)) {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, contents);
  }
  return root;
}
/** An installed package whose package.json declares native modules. */
function library(name, nativeModules, extra = {}) {
  const base = `node_modules/${name}`;
  return {
    [`${base}/package.json`]: JSON.stringify({
      name,
      version: "2.3.4",
      main: "index.js",
      "react-native-roku": nativeModules === undefined ? undefined : { nativeModules },
    }),
    [`${base}/index.js`]: `export const marker = "library-javascript";\n`,
    [`${base}/roku/RNCAsyncStorage.ts`]:
      "export default (platform: unknown) => ({ marker: 'roku-native-file' });\n",
    ...extra,
  };
}
const declared = { RNCAsyncStorage: "./roku/RNCAsyncStorage.ts" };

test("reads the native modules that dependencies declare, and only those", (t) => {
  const root = app(
    t,
    {
      ...library("lib-a", declared),
      ...library("@scope/lib-b", { RNBeta: "./roku/RNCAsyncStorage.ts" }),
      ...library("dev-only", { RNDev: "./roku/RNCAsyncStorage.ts" }),
      ...library("plain", undefined),
      // Nothing in a dependency runs: a package whose code would throw is only read.
      "node_modules/lib-a/index.js": "throw new Error('must not run');\n",
    },
    { "lib-a": "1", "@scope/lib-b": "1", plain: "1", missing: "1" },
  );
  const result = libraryNativeModules(root);
  assert.deepEqual(
    result.modules.map(({ name, file, package: owner, version }) => ({
      name,
      file,
      owner,
      version,
    })),
    [
      {
        name: "RNBeta",
        file: resolve(root, "node_modules/@scope/lib-b/roku/RNCAsyncStorage.ts"),
        owner: "@scope/lib-b",
        version: "2.3.4",
      },
      {
        name: "RNCAsyncStorage",
        file: resolve(root, "node_modules/lib-a/roku/RNCAsyncStorage.ts"),
        owner: "lib-a",
        version: "2.3.4",
      },
    ],
  );
  assert.deepEqual([...result.packages].sort(), ["@scope/lib-b", "lib-a"]);
});

test("finds a dependency installed above the app, as a workspace does", (t) => {
  const root = app(t, {
    ...Object.fromEntries(
      Object.entries(library("hoisted", declared)).map(([path, contents]) => [
        `../${path}`,
        contents,
      ]),
    ),
  });
  const inner = resolve(root, "packages/app");
  mkdirSync(inner, { recursive: true });
  writeFileSync(
    resolve(inner, "package.json"),
    JSON.stringify({ name: "inner", dependencies: { hoisted: "1" } }),
  );
  assert.deepEqual(
    libraryNativeModules(inner).modules.map((item) => item.name),
    ["RNCAsyncStorage"],
  );
});

test("an app with no declarations has no registrations, message or skipped package", (t) => {
  const root = app(t, library("plain", undefined), { plain: "1" });
  const result = libraryNativeModules(root);
  assert.deepEqual(result.modules, []);
  assert.equal(result.packages.size, 0);
  assert.deepEqual(nativeModuleRegistrations(result.modules), []);
  assert.equal(nativeModulesMessage(result.modules), undefined);
  // No package.json at all is not an error here; the build reports that itself.
  assert.deepEqual(libraryNativeModules(resolve(root, "nowhere")).modules, []);
});

test("registrations load the library's file only when the name is looked up", (t) => {
  const root = app(t, library("lib-a", declared), { "lib-a": "1" });
  const { modules } = libraryNativeModules(root);
  const file = resolve(root, "node_modules/lib-a/roku/RNCAsyncStorage.ts");
  assert.deepEqual(nativeModuleRegistrations(modules), [
    'import { registerNativeModule } from "react-native-roku/native";',
    `registerNativeModule("RNCAsyncStorage", (platform) => require(${JSON.stringify(file)}).default(platform));`,
  ]);
  assert.equal(
    nativeModulesMessage(modules),
    "Native modules from installed libraries: RNCAsyncStorage (lib-a@2.3.4).",
  );
});

test("invalid declarations stop the build with a message that names the package and the key", (t) => {
  const invalid = (nativeModules, files = {}) => {
    const root = app(t, { ...library("lib-a", nativeModules), ...files }, { "lib-a": "1" });
    return () => libraryNativeModules(root);
  };
  assert.throws(
    invalid(["./a.ts"]),
    /"react-native-roku.nativeModules" must map native module names/,
  );
  assert.throws(invalid("./a.ts"), /must map native module names to files/);
  assert.throws(
    invalid({ RNCAsyncStorage: "roku/RNCAsyncStorage.ts" }),
    /nativeModules\.RNCAsyncStorage" must be a path in the package starting with "\.\/"; got "roku\/RNCAsyncStorage.ts"/,
  );
  assert.throws(invalid({ RNCAsyncStorage: 4 }), /starting with "\.\/"; got 4/);
  assert.throws(
    invalid({ RNCAsyncStorage: "./roku/missing.ts" }),
    /node_modules\/lib-a\/package.json: .*"react-native-roku.nativeModules.RNCAsyncStorage" points to \.\/roku\/missing\.ts, which is not a file inside the package/,
  );
  assert.throws(
    invalid({ RNCAsyncStorage: "./roku" }),
    /\.\/roku, which is not a file inside the package/,
  );
  assert.throws(
    invalid(
      { RNCAsyncStorage: "./../outside.ts" },
      { "node_modules/outside.ts": "export default () => ({});\n" },
    ),
    /which is not a file inside the package/,
  );
  assert.throws(invalid({ "": "./roku/RNCAsyncStorage.ts" }), /empty native module name/);
});

test("a link inside the package cannot lead out of it", (t) => {
  const root = app(
    t,
    { ...library("lib-a", { RNCAsyncStorage: "./roku/link.ts" }), "elsewhere/real.ts": "x\n" },
    { "lib-a": "1" },
  );
  symlinkSync(resolve(root, "elsewhere/real.ts"), resolve(root, "node_modules/lib-a/roku/link.ts"));
  assert.throws(() => libraryNativeModules(root), /which is not a file inside the package/);
});

test("one native module name declared by two packages names both", (t) => {
  const root = app(
    t,
    { ...library("lib-a", declared), ...library("lib-b", declared) },
    {
      "lib-a": "1",
      "lib-b": "1",
    },
  );
  assert.throws(
    () => libraryNativeModules(root),
    /"RNCAsyncStorage" is declared by both lib-a and lib-b/,
  );
});

test("a package name comes from the first one or two segments of an import", () => {
  assert.equal(packageNameOf("lib"), "lib");
  assert.equal(packageNameOf("lib/sub/file"), "lib");
  assert.equal(packageNameOf("@scope/lib"), "@scope/lib");
  assert.equal(packageNameOf("@scope/lib/jest/mock"), "@scope/lib");
});

/** Bundles an app file like the Roku frontend does and returns the code. */
async function bundle(root, source, plan) {
  const result = await build({
    stdin: { contents: source, resolveDir: root, loader: "ts" },
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: "esm",
    logLevel: "silent",
    define: { __DEV__: "false" },
    plugins: [rokuPlugin({ root, library: plan, generatedDirectory: resolve(root, ".generated") })],
  });
  return result.outputFiles[0].text;
}
const adaptedFiles = {
  ...library(storage, declared),
  [`node_modules/${storage}/jest/mock.js`]: "export const marker = 'library-subpath';\n",
};
const useStorage = `import { marker } from "${storage}"; import { marker as sub } from "${storage}/jest/mock"; console.log(marker, sub);`;

test("esbuild bundles the real library, not its adapter, when it supplies native modules", async (t) => {
  const root = app(t, adaptedFiles, { [storage]: "1" });
  const code = await bundle(root, useStorage);
  assert.match(code, /library-javascript/);
  assert.match(code, /library-subpath/);
});

test("esbuild preserves an ordinary library import", async (t) => {
  // The same installed package, but the app does not depend on it by name in package.json.
  const root = app(t, adaptedFiles, {});
  assert.match(await bundle(root, useStorage), /library-javascript/);
});

/** A library with a web file and a React Native file of the same name, as many libraries have. */
const twoFlavours = (name, nativeModules) => ({
  ...library(name, nativeModules, {
    [`node_modules/${name}/index.js`]: `export { flavour } from "./src/impl";\n`,
    [`node_modules/${name}/src/impl.js`]: `export const flavour = "plain-file";\n`,
    [`node_modules/${name}/src/impl.native.js`]: `export const flavour = "native-file";\n`,
  }),
});

test("a library that supplies native modules runs its .native files, and no other library does", async (t) => {
  const root = app(
    t,
    { ...twoFlavours("lib-with-roku", declared), ...twoFlavours("lib-without", undefined) },
    { "lib-with-roku": "1", "lib-without": "1" },
  );
  const supplied = await bundle(
    root,
    `import { flavour } from "lib-with-roku"; console.log(flavour);`,
  );
  assert.match(supplied, /native-file/);
  assert.doesNotMatch(supplied, /plain-file/);
  const other = await bundle(root, `import { flavour } from "lib-without"; console.log(flavour);`);
  assert.match(other, /plain-file/);
  assert.doesNotMatch(other, /native-file/);

  const importer = resolve(root, "node_modules/lib-with-roku/index.js");
  assert.equal(
    resolveRokuRelative(importer, "./src/impl", undefined, new Set(["lib-with-roku"])),
    resolve(root, "node_modules/lib-with-roku/src/impl.native.js"),
  );
  // A .roku file still comes first, and the app's own order still decides when it sets one.
  writeFileSync(resolve(root, "node_modules/lib-with-roku/src/impl.roku.js"), "export {};\n");
  assert.equal(
    resolveRokuRelative(importer, "./src/impl", undefined, new Set(["lib-with-roku"])),
    resolve(root, "node_modules/lib-with-roku/src/impl.roku.js"),
  );
  assert.equal(
    resolveRokuRelative(importer, "./src/impl", { dependencies: [""] }, new Set(["lib-with-roku"])),
    resolve(root, "node_modules/lib-with-roku/src/impl.js"),
  );
});

test("Metro takes the real library, not its adapter, when it supplies native modules", (t) => {
  const own = app(t, adaptedFiles, { [storage]: "1" });
  const other = app(t, adaptedFiles, {});
  const origin = (root) => resolve(root, "App.tsx");
  const resolver = (root) => {
    const config = withRoku({ projectRoot: root, resolver: {} }, { root });
    return (name) =>
      config.resolver.resolveRequest(
        {
          originModulePath: origin(root),
          resolveRequest: (_context, request) => ({
            type: "sourceFile",
            filePath: resolve(root, "node_modules", request, "index.js"),
          }),
        },
        name,
        "roku",
      );
  };
  assert.equal(resolver(own)(storage).filePath, resolve(own, "node_modules", storage, "index.js"));
  assert.doesNotThrow(() => resolver(own)(`${storage}/jest/mock`));
  assert.equal(
    resolver(other)(storage).filePath,
    resolve(other, "node_modules", storage, "index.js"),
  );
});

test("a package that supplies native modules gets no native-code warning", () => {
  const metafile = {
    inputs: { "node_modules/native-lib/index.js": { imports: [] } },
    outputs: {
      "out.js": { inputs: { "node_modules/native-lib/index.js": { bytesInOutput: 10 } } },
    },
  };
  // A package that declares codegenConfig has native code.
  const root = realpathSync(mkdtempSync(resolve(tmpdir(), "rnr-library-warning-")));
  try {
    mkdirSync(resolve(root, "node_modules/native-lib"), { recursive: true });
    writeFileSync(
      resolve(root, "node_modules/native-lib/package.json"),
      JSON.stringify({ name: "native-lib", codegenConfig: {} }),
    );
    assert.deepEqual(
      findNativeLibraries(metafile, root).map((item) => item.name),
      ["native-lib"],
    );
    assert.deepEqual(findNativeLibraries(metafile, root, new Set(["native-lib"])), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const entryText = (key, entry, registrations = []) =>
  [
    'import { AppRegistry } from "react-native-roku/app-registry";',
    'import { mountRegisteredApplication } from "react-native-roku/application";',
    'import type { RokuHostContext } from "react-native-roku/host";',
    ...registrations,
    "",
    "export function mountApplication(context: RokuHostContext) {",
    "  return mountRegisteredApplication(context, {",
    `    appKey: ${JSON.stringify(key)},`,
    '    webRuntime: "portable",',
    "    errorScreen: true,",
    "    load() {",
    `      const entry = require(${JSON.stringify(entry)});`,
    `      AppRegistry.registerComponent(${JSON.stringify(key)}, () => entry.default);`,
    "    },",
    "  });",
    "}",
    "",
  ].join("\n");

async function project(t, files, dependencies) {
  const root = app(
    t,
    {
      "roku.config.json": '{"name":"App","entry":"App.tsx"}',
      "App.tsx": `import { marker } from "${storage}"; export default () => marker;`,
      ...files,
    },
    dependencies,
  );
  ensureAppLinks(root);
  const result = await prepareRokuProject(root);
  return { root, result };
}
const nativeWarning = (warnings) => warnings.filter((text) => /Android or iOS code/.test(text));

test("the generated entry registers a library's native modules and the bundle holds its own files", async (t) => {
  const { root, result } = await project(
    t,
    { ...adaptedFiles, [`node_modules/${storage}/android/build.gradle`]: "" },
    { [storage]: "1" },
  );
  const file = resolve(root, `node_modules/${storage}/roku/RNCAsyncStorage.ts`);
  assert.equal(
    readFileSync(resolve(result.generated, "application-entry.ts"), "utf8"),
    entryText("App", resolve(root, "App.tsx"), [
      'import { registerNativeModule } from "react-native-roku/native";',
      `registerNativeModule("RNCAsyncStorage", (platform) => require(${JSON.stringify(file)}).default(platform));`,
    ]),
  );
  const code = readFileSync(resolve(result.generated, "application.mjs"), "utf8");
  assert.match(code, /roku-native-file/);
  assert.match(code, /library-javascript/);
  assert.deepEqual(nativeWarning(result.warnings), []);
  assert.deepEqual(
    result.warnings.filter((text) => text.startsWith("Native modules from installed libraries")),
    [`Native modules from installed libraries: RNCAsyncStorage (${storage}@2.3.4).`],
  );
});

test("an app whose libraries declare nothing gets the entry it always got", async (t) => {
  const { root, result } = await project(t, {
    "node_modules/other-native/package.json": '{"name":"other-native","main":"index.js"}',
    "node_modules/other-native/index.js": "export const marker = 'other';\n",
    "node_modules/other-native/android/build.gradle": "",
    "App.tsx": 'import { marker } from "other-native"; export default () => marker;',
  });
  assert.equal(
    readFileSync(resolve(result.generated, "application-entry.ts"), "utf8"),
    entryText("App", resolve(root, "App.tsx")),
  );
  assert.doesNotMatch(
    readFileSync(resolve(result.generated, "application.mjs"), "utf8"),
    /registerNativeModule/,
  );
  assert.equal(
    result.warnings.some((text) => text.startsWith("Native modules from installed libraries")),
    false,
  );
});

// Native views: a library's package.json may declare "nativeComponents" as well, or instead.

/** An installed package whose package.json declares native modules, native views, or both. */
function viewLibrary(name, declarations, extra = {}) {
  const base = `node_modules/${name}`;
  return {
    [`${base}/package.json`]: JSON.stringify({
      name,
      version: "6.20.0-roku.0",
      main: "index.js",
      "react-native-roku": declarations,
    }),
    [`${base}/index.js`]: `export const marker = "library-javascript";\n`,
    [`${base}/roku/RCTVideo.tsx`]:
      "export default (platform: unknown) => () => 'roku-view-file';\n",
    [`${base}/roku/VideoManager.ts`]:
      "export default (platform: unknown) => ({ marker: 'roku-module-file' });\n",
    ...extra,
  };
}
const views = { RCTVideo: "./roku/RCTVideo.tsx" };
const both = { nativeModules: { VideoManager: "./roku/VideoManager.ts" }, nativeComponents: views };

test("reads the native views that dependencies declare, with or without modules", (t) => {
  const root = app(
    t,
    {
      ...viewLibrary("lib-a", { nativeComponents: { RCTA: "./roku/RCTVideo.tsx" } }),
      ...viewLibrary("@scope/lib-b", {
        nativeModules: { VideoManager: "./roku/VideoManager.ts" },
        nativeComponents: { RCTB: "./roku/RCTVideo.tsx" },
      }),
      ...viewLibrary("lib-c", { nativeModules: { RNOther: "./roku/VideoManager.ts" } }),
      ...viewLibrary("plain", undefined),
      // Nothing in a dependency runs: a package whose code would throw is only read.
      "node_modules/lib-a/index.js": "throw new Error('must not run');\n",
    },
    { "lib-a": "1", "@scope/lib-b": "1", "lib-c": "1", plain: "1" },
  );
  const result = libraryNativeModules(root);
  const summary = (items) =>
    items.map(({ name, file, package: owner, version }) => ({ name, file, owner, version }));
  assert.deepEqual(summary(result.components), [
    {
      name: "RCTA",
      file: resolve(root, "node_modules/lib-a/roku/RCTVideo.tsx"),
      owner: "lib-a",
      version: "6.20.0-roku.0",
    },
    {
      name: "RCTB",
      file: resolve(root, "node_modules/@scope/lib-b/roku/RCTVideo.tsx"),
      owner: "@scope/lib-b",
      version: "6.20.0-roku.0",
    },
  ]);
  assert.deepEqual(
    result.modules.map((item) => item.name),
    ["RNOther", "VideoManager"],
  );
  // Either key alone, or both, makes a package one that supplies its own Roku code.
  assert.deepEqual([...result.packages].sort(), ["@scope/lib-b", "lib-a", "lib-c"]);
});

test("a module and a view may share a name, in one package or across two", (t) => {
  const root = app(
    t,
    {
      ...viewLibrary("lib-a", {
        nativeModules: { RCTShared: "./roku/VideoManager.ts" },
        nativeComponents: { RCTShared: "./roku/RCTVideo.tsx" },
      }),
      ...viewLibrary("lib-b", {
        nativeComponents: { RNOnlyModuleElsewhere: "./roku/RCTVideo.tsx" },
      }),
      ...viewLibrary("lib-c", {
        nativeModules: { RNOnlyModuleElsewhere: "./roku/VideoManager.ts" },
      }),
    },
    { "lib-a": "1", "lib-b": "1", "lib-c": "1" },
  );
  const result = libraryNativeModules(root);
  assert.deepEqual(
    result.modules.map((item) => item.name),
    ["RCTShared", "RNOnlyModuleElsewhere"],
  );
  assert.deepEqual(
    result.components.map((item) => item.name),
    ["RCTShared", "RNOnlyModuleElsewhere"],
  );
});

test("a library with no views declared has none, and an app with no declarations has no view lines", (t) => {
  const root = app(t, library("lib-a", declared), { "lib-a": "1" });
  assert.deepEqual(libraryNativeModules(root).components, []);
  assert.deepEqual(nativeComponentRegistrations([]), []);
  assert.deepEqual(libraryNativeModules(resolve(root, "nowhere")).components, []);
});

test("invalid view declarations stop the build with a message that names the package and the key", (t) => {
  const invalid = (nativeComponents, files = {}) => {
    const root = app(
      t,
      { ...viewLibrary("lib-a", { nativeComponents }), ...files },
      { "lib-a": "1" },
    );
    return () => libraryNativeModules(root);
  };
  assert.throws(
    invalid(["./a.tsx"]),
    /"react-native-roku.nativeComponents" must map native component names to files in the package, for example \{"RCTVideo": "\.\/roku\/RCTVideo.tsx"\}/,
  );
  assert.throws(invalid("./a.tsx"), /must map native component names to files/);
  assert.throws(invalid(null), /must map native component names to files/);
  assert.throws(
    invalid({ RCTVideo: "roku/RCTVideo.tsx" }),
    /nativeComponents\.RCTVideo" must be a path in the package starting with "\.\/"; got "roku\/RCTVideo.tsx"/,
  );
  assert.throws(invalid({ RCTVideo: 4 }), /starting with "\.\/"; got 4/);
  assert.throws(
    invalid({ RCTVideo: "./roku/missing.tsx" }),
    /node_modules\/lib-a\/package.json: .*"react-native-roku.nativeComponents.RCTVideo" points to \.\/roku\/missing\.tsx, which is not a file inside the package/,
  );
  assert.throws(
    invalid({ RCTVideo: "./roku" }),
    /\.\/roku, which is not a file inside the package/,
  );
  assert.throws(
    invalid(
      { RCTVideo: "./../outside.tsx" },
      { "node_modules/outside.tsx": "export default () => () => null;\n" },
    ),
    /which is not a file inside the package/,
  );
  assert.throws(invalid({ "": "./roku/RCTVideo.tsx" }), /empty native component name/);
});

test("a link inside the package cannot lead a view out of it", (t) => {
  const root = app(
    t,
    {
      ...viewLibrary("lib-a", { nativeComponents: { RCTVideo: "./roku/link.tsx" } }),
      "elsewhere/real.tsx": "x\n",
    },
    { "lib-a": "1" },
  );
  symlinkSync(
    resolve(root, "elsewhere/real.tsx"),
    resolve(root, "node_modules/lib-a/roku/link.tsx"),
  );
  assert.throws(() => libraryNativeModules(root), /which is not a file inside the package/);
});

test("one native component name declared by two packages names both", (t) => {
  const root = app(
    t,
    {
      ...viewLibrary("lib-a", { nativeComponents: views }),
      ...viewLibrary("lib-b", { nativeComponents: views }),
    },
    { "lib-a": "1", "lib-b": "1" },
  );
  assert.throws(
    () => libraryNativeModules(root),
    /The native component "RCTVideo" is declared by both lib-a and lib-b\. Only one installed library can supply a native component of one name\./,
  );
});

test("view registrations load the library's file only when the name is looked up", (t) => {
  const root = app(
    t,
    {
      ...viewLibrary("react-native-video", both),
      ...viewLibrary("lib-a", { nativeComponents: { RCTAlpha: "./roku/RCTVideo.tsx" } }),
    },
    { "react-native-video": "1", "lib-a": "1" },
  );
  const { modules, components } = libraryNativeModules(root);
  const video = resolve(root, "node_modules/react-native-video/roku/RCTVideo.tsx");
  const alpha = resolve(root, "node_modules/lib-a/roku/RCTVideo.tsx");
  assert.deepEqual(nativeComponentRegistrations(components), [
    'import { registerNativeComponent } from "react-native-roku/native";',
    `registerNativeComponent("RCTAlpha", (platform) => require(${JSON.stringify(alpha)}).default(platform));`,
    `registerNativeComponent("RCTVideo", (platform) => require(${JSON.stringify(video)}).default(platform));`,
  ]);
  // The module lines are the ones they always were.
  assert.deepEqual(nativeModuleRegistrations(modules), [
    'import { registerNativeModule } from "react-native-roku/native";',
    `registerNativeModule("VideoManager", (platform) => require(${JSON.stringify(
      resolve(root, "node_modules/react-native-video/roku/VideoManager.ts"),
    )}).default(platform));`,
  ]);
  assert.equal(
    nativeModulesMessage(modules, components),
    "Native modules and views from installed libraries: VideoManager, RCTVideo (view) (react-native-video@6.20.0-roku.0); RCTAlpha (view) (lib-a@6.20.0-roku.0).",
  );
  assert.equal(
    nativeModulesMessage([], components),
    "Native views from installed libraries: RCTAlpha (view) (lib-a@6.20.0-roku.0); RCTVideo (view) (react-native-video@6.20.0-roku.0).",
  );
  assert.equal(
    nativeModulesMessage(modules, []),
    "Native modules from installed libraries: VideoManager (react-native-video@6.20.0-roku.0).",
  );
  assert.equal(nativeModulesMessage([], []), undefined);
});

for (const [kind, declarations] of [
  ["views", { nativeComponents: views }],
  ["modules", { nativeModules: { VideoManager: "./roku/VideoManager.ts" } }],
]) {
  test(`a package that supplies only ${kind} keeps its real JavaScript and its .native files, with no warning`, async (t) => {
    const root = app(
      t,
      {
        ...viewLibrary(storage, declarations, {
          [`node_modules/${storage}/index.js`]: `export { flavour } from "./src/impl"; export const marker = "library-javascript";\n`,
          [`node_modules/${storage}/src/impl.js`]: `export const flavour = "plain-file";\n`,
          [`node_modules/${storage}/src/impl.native.js`]: `export const flavour = "native-file";\n`,
          [`node_modules/${storage}/jest/mock.js`]: "export const marker = 'library-subpath';\n",
        }),
      },
      { [storage]: "1" },
    );
    const code = await bundle(
      root,
      `import { marker, flavour } from "${storage}"; import { marker as sub } from "${storage}/jest/mock"; console.log(marker, sub, flavour);`,
    );
    assert.match(code, /library-javascript/);
    assert.match(code, /library-subpath/);
    assert.match(code, /native-file/);
    assert.doesNotMatch(code, /plain-file|C21_STORAGE_HOST/);

    const metafile = {
      inputs: { "node_modules/native-lib/index.js": { imports: [] } },
      outputs: {
        "out.js": { inputs: { "node_modules/native-lib/index.js": { bytesInOutput: 10 } } },
      },
    };
    mkdirSync(resolve(root, "node_modules/native-lib"), { recursive: true });
    writeFileSync(
      resolve(root, "node_modules/native-lib/package.json"),
      JSON.stringify({ name: "native-lib", codegenConfig: {} }),
    );
    assert.deepEqual(
      findNativeLibraries(metafile, root).map((item) => item.name),
      ["native-lib"],
    );
    const { packages } = libraryNativeModules(root);
    assert.deepEqual([...packages], [storage]);
    assert.deepEqual(
      findNativeLibraries(
        {
          ...metafile,
          outputs: {
            "out.js": { inputs: { [`node_modules/${storage}/index.js`]: { bytesInOutput: 1 } } },
          },
        },
        root,
        packages,
      ),
      [],
    );
  });
}

test("Metro takes the real library when it only supplies views", (t) => {
  const root = app(t, viewLibrary(storage, { nativeComponents: views }), { [storage]: "1" });
  const config = withRoku({ projectRoot: root, resolver: {} }, { root });
  const resolveAs = (name) =>
    config.resolver.resolveRequest(
      {
        originModulePath: resolve(root, "App.tsx"),
        resolveRequest: (_context, request) => ({
          type: "sourceFile",
          filePath: resolve(root, "node_modules", request, "index.js"),
        }),
      },
      name,
      "roku",
    );
  assert.equal(resolveAs(storage).filePath, resolve(root, "node_modules", storage, "index.js"));
  assert.doesNotThrow(() => resolveAs(`${storage}/jest/mock`));
});

test("the generated entry registers a library's native views and the bundle holds its file", async (t) => {
  const { root, result } = await project(
    t,
    {
      ...viewLibrary(storage, both, {
        [`node_modules/${storage}/roku/RCTVideo.tsx`]:
          "export default (platform: unknown) => () => 'roku-view-file';\n",
        [`node_modules/${storage}/android/build.gradle`]: "",
      }),
    },
    { [storage]: "1" },
  );
  const view = resolve(root, `node_modules/${storage}/roku/RCTVideo.tsx`);
  const module = resolve(root, `node_modules/${storage}/roku/VideoManager.ts`);
  assert.equal(
    readFileSync(resolve(result.generated, "application-entry.ts"), "utf8"),
    entryText("App", resolve(root, "App.tsx"), [
      'import { registerNativeModule } from "react-native-roku/native";',
      `registerNativeModule("VideoManager", (platform) => require(${JSON.stringify(module)}).default(platform));`,
      'import { registerNativeComponent } from "react-native-roku/native";',
      `registerNativeComponent("RCTVideo", (platform) => require(${JSON.stringify(view)}).default(platform));`,
    ]),
  );
  const code = readFileSync(resolve(result.generated, "application.mjs"), "utf8");
  assert.match(code, /roku-view-file/);
  assert.match(code, /roku-module-file/);
  assert.match(code, /library-javascript/);
  assert.deepEqual(nativeWarning(result.warnings), []);
  assert.deepEqual(
    result.warnings.filter((text) => text.startsWith("Native ")),
    [
      `Native modules and views from installed libraries: VideoManager, RCTVideo (view) (${storage}@6.20.0-roku.0).`,
    ],
  );
});

test("a library that declares only views gets just the view registration", async (t) => {
  const { root, result } = await project(t, viewLibrary(storage, { nativeComponents: views }), {
    [storage]: "1",
  });
  const view = resolve(root, `node_modules/${storage}/roku/RCTVideo.tsx`);
  assert.equal(
    readFileSync(resolve(result.generated, "application-entry.ts"), "utf8"),
    entryText("App", resolve(root, "App.tsx"), [
      'import { registerNativeComponent } from "react-native-roku/native";',
      `registerNativeComponent("RCTVideo", (platform) => require(${JSON.stringify(view)}).default(platform));`,
    ]),
  );
  const code = readFileSync(resolve(result.generated, "application.mjs"), "utf8");
  assert.match(code, /roku-view-file/);
  assert.doesNotMatch(code, /registerNativeModule/);
  assert.deepEqual(
    result.warnings.filter((text) => text.startsWith("Native ")),
    [`Native views from installed libraries: RCTVideo (view) (${storage}@6.20.0-roku.0).`],
  );
});

// Companion packages: Roku support for a library the app's author does not own.

const companionName = "react-native-roku-async-storage";
/** The installed library, with its web and React Native files, and an Android folder. */
function servedLibrary(version = "2.2.0") {
  const base = `node_modules/${storage}`;
  return {
    [`${base}/package.json`]: JSON.stringify({ name: storage, version, main: "index.js" }),
    [`${base}/index.js`]: `export { flavour } from "./src/impl"; export const marker = "library-javascript";\n`,
    [`${base}/src/impl.js`]: `export const flavour = "plain-file";\n`,
    [`${base}/src/impl.native.js`]: `export const flavour = "native-file";\n`,
    [`${base}/jest/mock.js`]: "export const marker = 'library-subpath';\n",
    [`${base}/android/build.gradle`]: "",
  };
}
/** A companion package: only its package.json and Roku files. */
function companion(roku, { version = "0.1.0", peerDependencies, name = companionName } = {}) {
  const base = `node_modules/${name}`;
  return {
    [`${base}/package.json`]: JSON.stringify({
      name,
      version,
      ...(peerDependencies ? { peerDependencies } : {}),
      "react-native-roku": roku,
    }),
    [`${base}/roku/RNCAsyncStorage.ts`]:
      "export default (platform: unknown) => ({ marker: 'companion-module-file' });\n",
    [`${base}/roku/RCTStorageView.tsx`]:
      "export default (platform: unknown) => () => 'companion-view-file';\n",
  };
}
const serves = { for: storage, nativeModules: declared };
const bothInstalled = { [storage]: "2", [companionName]: "0.1.0" };

test("a companion's declarations count when the library it serves is installed", (t) => {
  const root = app(t, { ...servedLibrary(), ...companion(serves) }, bothInstalled);
  const result = libraryNativeModules(root);
  assert.deepEqual(
    result.modules.map(({ name, package: owner, version, for: library }) => ({
      name,
      owner,
      version,
      library,
    })),
    [
      {
        name: "RNCAsyncStorage",
        owner: companionName,
        version: "0.1.0",
        library: { name: storage, version: "2.2.0" },
      },
    ],
  );
  // The companion and the library it serves both supply their own Roku code.
  assert.deepEqual([...result.packages].sort(), [companionName, storage].sort());
  assert.deepEqual(result.warnings, []);
  assert.equal(
    nativeModulesMessage(result.modules, result.components),
    `Native modules from installed libraries: RNCAsyncStorage (${companionName}@0.1.0 for ${storage}@2.2.0).`,
  );
  const file = resolve(root, `node_modules/${companionName}/roku/RNCAsyncStorage.ts`);
  assert.deepEqual(nativeModuleRegistrations(result.modules), [
    'import { registerNativeModule } from "react-native-roku/native";',
    `registerNativeModule("RNCAsyncStorage", (platform) => require(${JSON.stringify(file)}).default(platform));`,
  ]);
});

test("a companion can serve a library with views, and the message marks them", (t) => {
  const root = app(
    t,
    {
      ...servedLibrary(),
      ...companion({
        for: storage,
        nativeComponents: { RCTStorageView: "./roku/RCTStorageView.tsx" },
      }),
    },
    bothInstalled,
  );
  const { modules, components, packages } = libraryNativeModules(root);
  assert.deepEqual(modules, []);
  assert.deepEqual([...packages].sort(), [companionName, storage].sort());
  assert.equal(
    nativeModulesMessage(modules, components),
    `Native views from installed libraries: RCTStorageView (view) (${companionName}@0.1.0 for ${storage}@2.2.0).`,
  );
});

test("a package without a companion keeps the message it always had", (t) => {
  const root = app(t, library("lib-a", declared), { "lib-a": "1" });
  const { modules, components } = libraryNativeModules(root);
  assert.equal(modules[0].for, undefined);
  assert.equal(
    nativeModulesMessage(modules, components),
    "Native modules from installed libraries: RNCAsyncStorage (lib-a@2.3.4).",
  );
});

test("two companions for one library are fine until they clash on a native name", (t) => {
  const second = "react-native-roku-async-storage-extra";
  const files = (clash) => ({
    ...servedLibrary(),
    ...companion(serves),
    ...companion(
      {
        for: storage,
        nativeModules: { [clash ? "RNCAsyncStorage" : "RNOther"]: "./roku/RNCAsyncStorage.ts" },
      },
      { name: second },
    ),
  });
  const dependencies = { ...bothInstalled, [second]: "1" };
  const fine = libraryNativeModules(app(t, files(false), dependencies));
  assert.deepEqual(
    fine.modules.map((item) => item.name),
    ["RNCAsyncStorage", "RNOther"],
  );
  assert.deepEqual(fine.packages.size, 3);
  assert.throws(
    () => libraryNativeModules(app(t, files(true), dependencies)),
    new RegExp(`"RNCAsyncStorage" is declared by both ${companionName} and ${second}`),
  );
});

test("a companion whose library is not installed is not used, and says so once", (t) => {
  const root = app(t, companion({ for: storage, ...serves }), { [companionName]: "0.1.0" });
  const result = libraryNativeModules(root);
  assert.deepEqual(result.modules, []);
  assert.deepEqual(result.components, []);
  assert.equal(result.packages.size, 0);
  assert.deepEqual(result.warnings, [
    `${companionName} supplies Roku support for ${storage}, which this app does not install, so it is not used.`,
  ]);
  assert.equal(nativeModulesMessage(result.modules, result.components), undefined);
});

test("a library installed above the app, as a workspace does, is found", (t) => {
  // Its own parent folder, so no other test sees the hoisted packages.
  const parent = realpathSync(mkdtempSync(resolve(tmpdir(), "rnr-library-hoisted-")));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const inner = resolve(parent, "packages/app");
  for (const [path, contents] of Object.entries({
    ...servedLibrary(),
    ...companion(serves),
    "packages/app/package.json": JSON.stringify({ name: "inner", dependencies: bothInstalled }),
  })) {
    mkdirSync(dirname(resolve(parent, path)), { recursive: true });
    writeFileSync(resolve(parent, path), contents);
  }
  const result = libraryNativeModules(inner);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual([...result.packages].sort(), [companionName, storage].sort());
});

const versionWarnings = (t, installed, peerDependencies) =>
  libraryNativeModules(
    app(
      t,
      { ...servedLibrary(installed), ...companion(serves, { peerDependencies }) },
      bothInstalled,
    ),
  ).warnings;

test("a library outside the companion's peer range gives one warning, and others none", (t) => {
  assert.deepEqual(versionWarnings(t, "3.0.0", { [storage]: "^2.1.0" }), [
    `${companionName}@0.1.0 was tested with ${storage} ^2.1.0, and 3.0.0 is installed. Its Roku support may be incomplete.`,
  ]);
  assert.deepEqual(versionWarnings(t, "2.0.0", { [storage]: "^2.1.0" }).length, 1);
  assert.deepEqual(versionWarnings(t, "2.2.0", { [storage]: "^2.1.0" }), []);
  assert.deepEqual(versionWarnings(t, "2.2.9", { [storage]: "~2.2.0" }), []);
  assert.deepEqual(versionWarnings(t, "2.3.0", { [storage]: "~2.2.0" }), [
    `${companionName}@0.1.0 was tested with ${storage} ~2.2.0, and 2.3.0 is installed. Its Roku support may be incomplete.`,
  ]);
  // A prerelease of a matching version satisfies the range.
  assert.deepEqual(versionWarnings(t, "2.2.0-rc.1", { [storage]: "^2.1.0" }), []);
  // No range for the library, a range for something else, or a range that is not semver.
  assert.deepEqual(versionWarnings(t, "3.0.0", undefined), []);
  assert.deepEqual(versionWarnings(t, "3.0.0", { react: "^19" }), []);
  assert.deepEqual(versionWarnings(t, "3.0.0", { [storage]: "workspace:*" }), []);
  assert.deepEqual(versionWarnings(t, "3.0.0", { [storage]: "not a range" }), []);
});

test("invalid companion declarations stop the build with a message that names the package", (t) => {
  const invalid = (roku) => {
    const root = app(t, { ...servedLibrary(), ...companion(roku) }, bothInstalled);
    return () => libraryNativeModules(root);
  };
  for (const bad of [4, "", ["lib"], {}, null, true])
    assert.throws(
      invalid({ for: bad, nativeModules: declared }),
      new RegExp(
        `node_modules/${companionName}/package.json: "react-native-roku.for" must be the name of the library the package gives Roku support to`,
      ),
      JSON.stringify(bad),
    );
  assert.throws(
    invalid({ for: storage }),
    new RegExp(
      `package.json: "react-native-roku.for" names ${storage}, but the package declares no "nativeModules" or "nativeComponents"`,
    ),
  );
  // Declaring nothing is an error even when the library is not installed.
  const root = app(t, companion({ for: "not-installed" }), { [companionName]: "1" });
  assert.throws(
    () => libraryNativeModules(root),
    /declares no "nativeModules" or "nativeComponents"/,
  );
});

test("esbuild and Metro take the real library when a companion serves it", async (t) => {
  const root = app(t, { ...servedLibrary(), ...companion(serves) }, bothInstalled);
  const code = await bundle(
    root,
    `import { marker, flavour } from "${storage}"; import { marker as sub } from "${storage}/jest/mock"; console.log(marker, sub, flavour);`,
  );
  assert.match(code, /library-javascript/);
  assert.match(code, /library-subpath/);
  assert.match(code, /native-file/);
  assert.doesNotMatch(code, /plain-file|C21_STORAGE_HOST/);

  const config = withRoku({ projectRoot: root, resolver: {} }, { root });
  const resolveAs = (name) =>
    config.resolver.resolveRequest(
      {
        originModulePath: resolve(root, "App.tsx"),
        resolveRequest: (_context, request) => ({
          type: "sourceFile",
          filePath: resolve(root, "node_modules", request, "index.js"),
        }),
      },
      name,
      "roku",
    );
  assert.equal(resolveAs(storage).filePath, resolve(root, "node_modules", storage, "index.js"));
  assert.doesNotThrow(() => resolveAs(`${storage}/jest/mock`));
});

test("the build registers a companion's files and bundles them with the library's own", async (t) => {
  const { root, result } = await project(
    t,
    {
      ...servedLibrary(),
      ...companion(serves),
      "App.tsx": `import { marker, flavour } from "${storage}"; export default () => marker + flavour;`,
    },
    bothInstalled,
  );
  const file = resolve(root, `node_modules/${companionName}/roku/RNCAsyncStorage.ts`);
  assert.equal(
    readFileSync(resolve(result.generated, "application-entry.ts"), "utf8"),
    entryText("App", resolve(root, "App.tsx"), [
      'import { registerNativeModule } from "react-native-roku/native";',
      `registerNativeModule("RNCAsyncStorage", (platform) => require(${JSON.stringify(file)}).default(platform));`,
    ]),
  );
  const code = readFileSync(resolve(result.generated, "application.mjs"), "utf8");
  assert.match(code, /companion-module-file/);
  assert.match(code, /library-javascript/);
  assert.match(code, /native-file/);
  // The adapter's own message is not in the bundle.
  assert.doesNotMatch(code, /plain-file|cannot list AsyncStorage keys/);
  assert.deepEqual(nativeWarning(result.warnings), []);
  assert.deepEqual(
    result.warnings.filter((text) => text.startsWith("Native ")),
    [
      `Native modules from installed libraries: RNCAsyncStorage (${companionName}@0.1.0 for ${storage}@2.2.0).`,
    ],
  );
});

test("the build warns once when the library is outside the companion's range", async (t) => {
  const { result } = await project(
    t,
    {
      ...servedLibrary("3.1.0"),
      ...companion(serves, { peerDependencies: { [storage]: "^2.1.0" } }),
    },
    bothInstalled,
  );
  assert.deepEqual(
    result.warnings.filter((text) => text.includes("was tested with")),
    [
      `${companionName}@0.1.0 was tested with ${storage} ^2.1.0, and 3.1.0 is installed. Its Roku support may be incomplete.`,
    ],
  );
});

test("the build leaves a companion out and says so when its library is not installed", async (t) => {
  const { root, result } = await project(
    t,
    { ...companion(serves), "App.tsx": "export default () => 'app';\n" },
    { [companionName]: "0.1.0" },
  );
  assert.equal(
    readFileSync(resolve(result.generated, "application-entry.ts"), "utf8"),
    entryText("App", resolve(root, "App.tsx")),
  );
  assert.doesNotMatch(
    readFileSync(resolve(result.generated, "application.mjs"), "utf8"),
    /companion-module-file|registerNativeModule/,
  );
  assert.deepEqual(
    result.warnings.filter((text) => text.includes("supplies Roku support")),
    [
      `${companionName} supplies Roku support for ${storage}, which this app does not install, so it is not used.`,
    ],
  );
  assert.equal(
    result.warnings.some((text) => text.startsWith("Native modules")),
    false,
  );
});

/** A fake installed package with no Roku declarations. */
const installed = (name, version = "1.0.0") => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, version, main: "index.js" }),
  [`node_modules/${name}/index.js`]: "export const marker = 'plain-library';\n",
});
/** An app that reads `NativeModules` and installs the given libraries. */
async function builtInProject(t, libraries) {
  const { root, result } = await project(
    t,
    {
      ...Object.assign({}, ...libraries.map((name) => installed(name))),
      "App.tsx": `import { NativeModules } from "react-native"; export default () => String(NativeModules.RNFSManager);`,
    },
    Object.fromEntries(libraries.map((name) => [name, "1"])),
  );
  const code = readFileSync(resolve(result.generated, "application.mjs"), "utf8");
  return {
    root,
    result,
    code,
    entry: readFileSync(resolve(result.generated, "application-entry.ts"), "utf8"),
  };
}
// A string only the track-player module has, and one only the purchases module has.
const trackPlayerText = "TrackPlayer needs setupPlayer in a mounted root";
const purchasesText = "Purchases-CustomerInfoUpdated";

test("a build of an app that reads NativeModules and installs none of the libraries carries none of their code", async (t) => {
  const { root, result, code, entry } = await builtInProject(t, []);
  assert.equal(entry, entryText("App", resolve(root, "App.tsx")));
  assert.doesNotMatch(code, new RegExp(`${trackPlayerText}|${purchasesText}|registerNativeModule`));
  assert.doesNotMatch(
    code,
    /RNFSManager is part of|AmplitudeNetworkConnectivityChanged|RokuSovranStoreAction/,
  );
  assert.equal(
    result.warnings.some((text) => text.startsWith("Native modules")),
    false,
  );
  t.diagnostic(`bundle with no supported library installed: ${Buffer.byteLength(code)} bytes`);
});

test("installing ordinary packages never injects native factories", async (t) => {
  const plain = await builtInProject(t, [
    "react-native-track-player",
    "react-native-purchases",
    "react-native-fs",
  ]);
  assert.equal(plain.entry, entryText("App", resolve(plain.root, "App.tsx")));
  assert.doesNotMatch(
    plain.code,
    new RegExp(`${trackPlayerText}|${purchasesText}|registerNativeModule`),
  );
});

async function ownedEntry(t) {
  const files = {
    ...servedLibrary(),
    ["node_modules/" + storage + "/package.json"]: JSON.stringify({
      name: storage,
      version: "2.2.0",
      main: "index.js",
      "react-native-roku": { entry: "./roku/index.ts" },
    }),
    ["node_modules/" + storage + "/roku/index.ts"]: 'export default "library-owned-roku";',
    ["node_modules/other/node_modules/" + storage + "/package.json"]: JSON.stringify({
      name: storage,
      version: "3.0.0",
    }),
  };
  const root = app(t, files, { [storage]: "2.2.0" });
  const plan = libraryNativeModules(root);
  assert.equal(suppliesImport(plan, storage, root), true);
  assert.equal(suppliesImport(plan, storage, resolve(root, "node_modules/other")), false);
  const source = 'import value from "' + storage + '"; console.log(value)';
  assert.match(await bundle(root, source, plan), /library-owned-roku/);
  const metro = withRoku({ projectRoot: root }, { library: plan }).resolver.resolveRequest;
  const context = { originModulePath: resolve(root, "entry.js") };
  assert.equal(
    metro(context, storage, "roku").filePath,
    resolve(root, "node_modules", storage, "roku/index.ts"),
  );
  return { root, source, context };
}
test("a package owns its Roku entry without changing the app or other platforms", async (t) => {
  const { root } = await ownedEntry(t);
  writeFileSync(resolve(root, "roku.config.json"), JSON.stringify({ legacyAdapters: true }));
  assert.throws(() => libraryNativeModules(root), /retired/);
});

test("package-owned Roku entries must stay in the declaring package", (t) => {
  for (const entry of ["../outside.ts", "./missing.ts", 42]) {
    const root = app(
      t,
      {
        ["node_modules/" + storage + "/package.json"]: JSON.stringify({
          name: storage,
          "react-native-roku": { entry },
        }),
      },
      { [storage]: "2" },
    );
    assert.throws(() => libraryNativeModules(root), /entry/);
  }
});

test("package-owned subpaths are scoped to the declaring copy in both bundlers", async (t) => {
  const root = app(t, {
    "node_modules/example/package.json": JSON.stringify({
      name: "example",
      "react-native-roku": { subpaths: { "widgets/view": "./roku/view.ts" } },
    }),
    "node_modules/example/roku/view.ts": 'export default "third-party-widget"',
  });
  const plan = libraryNativeModules(root, ["example"]);
  const source = 'import view from "example/widgets/view"; console.log(view);';
  assert.match(await bundle(root, source, plan), /third-party-widget/);
  const metro = withRoku({ projectRoot: root }, { library: plan }).resolver.resolveRequest;
  assert.equal(
    metro({ originModulePath: resolve(root, "app.ts") }, "example/widgets/view", "roku").filePath,
    resolve(root, "node_modules/example/roku/view.ts"),
  );
  assert.equal(plan.entries.has("example"), false);
  assert.equal(libraryNativeModules(root).entries.size, 0);
});

test("subpaths reject unsafe keys and files outside the package", (t) => {
  for (const subpaths of [
    { "/name": "./view.ts" },
    { "../sibling": "./view.ts" },
    { "package.json": "./view.ts" },
    { view: "../outside.ts" },
    [],
    null,
  ]) {
    const root = app(
      t,
      {
        "node_modules/example/package.json": JSON.stringify({
          name: "example",
          "react-native-roku": { subpaths },
        }),
        "node_modules/example/view.ts": "export default 1",
        "node_modules/outside.ts": "export default 2",
      },
      { example: "1" },
    );
    assert.throws(() => libraryNativeModules(root), /subpath/i);
  }
});

test("a bare app keeps library implementations out of React Native core", async (t) => {
  const root = app(t, {});
  ensureAppLinks(root);
  const result = await build({
    stdin: {
      contents:
        'import {Animated,ActivityIndicator,Linking,SafeAreaView} from "react-native"; console.log(Animated,ActivityIndicator,Linking,SafeAreaView);',
      resolveDir: root,
    },
    absWorkingDir: root,
    bundle: true,
    write: false,
    metafile: true,
    format: "esm",
    define: { __DEV__: "false" },
    plugins: [rokuPlugin({ root })],
  });
  const files = Object.keys(result.metafile.inputs);
  assert.ok(files.some((file) => file.endsWith("/animation/motion.ts")));
  assert.deepEqual(
    files.filter((file) =>
      /\/(?:animation\/(?:reanimated|worklets)|react-native\/(?:gestureHandler|safeArea|screens)|media\/reactNativeVideo|navigation\/expoRouter|services\/(?:expoLinking|expoConstants|asyncStorage))\.ts$/.test(
        file,
      ),
    ),
    [],
  );
});

test("workspace, transitive, optional and peer links use their own manifests exactly once", (t) => {
  const root = app(
    t,
    {
      "packages/ui/package.json": JSON.stringify({
        name: "ui",
        dependencies: { animation: "*" },
        optionalDependencies: { absent: "*", optional: "*" },
      }),
      "packages/ui/node_modules/animation/package.json": JSON.stringify({
        name: "animation",
        peerDependencies: { worklets: "*" },
      }),
      "packages/ui/node_modules/worklets/package.json": JSON.stringify({
        name: "worklets",
        dependencies: { ui: "*" },
        "react-native-roku": { entry: "./entry.ts" },
      }),
      "packages/ui/node_modules/worklets/entry.ts": "export default 'worklets';",
      "node_modules/optional/package.json": JSON.stringify({
        name: "optional",
        "react-native-roku": { nativeModules: { Storage: "./store.ts" } },
      }),
      "node_modules/optional/store.ts": "export default () => ({});",
      "node_modules/worklets/package.json": JSON.stringify({ name: "worklets" }),
      "node_modules/unrelated/package.json": JSON.stringify({
        name: "unrelated",
        "react-native-roku": { entry: "./missing.js" },
      }),
    },
    { ui: "workspace:*", optional: "*" },
  );
  symlinkSync(resolve(root, "packages/ui"), resolve(root, "node_modules/ui"), "dir");
  const plan = libraryNativeModules(root);
  assert.equal(
    plan.entries.get("worklets"),
    resolve(root, "packages/ui/node_modules/worklets/entry.ts"),
  );
  assert.deepEqual(
    plan.modules.map((m) => m.name),
    ["Storage"],
  );
  assert.equal(suppliesImport(plan, "worklets", root), false);
  assert.equal(
    suppliesImport(plan, "worklets", resolve(root, "packages/ui/node_modules/animation")),
    true,
  );
});

test("an optional renderer peer is checked before registration and in the author CLI", (t) => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
  const root = app(t, library("example", declared), { example: "*" });
  const directory = resolve(root, "node_modules/example");
  const file = resolve(directory, "package.json");
  const pkg = JSON.parse(readFileSync(file));
  const legacy = checkLibrary(directory);
  assert.equal(legacy.rendererPeer.range, null);
  assert.match(renderLibraryCheck(legacy), /no peer declared/);
  assert.equal(libraryNativeModules(root).modules.length, 1);
  pkg.peerDependenciesMeta = { "react-native-roku": { optional: true } };
  const setRange = (range) => {
    pkg.peerDependencies = { "react-native-roku": range };
    writeFileSync(file, JSON.stringify(pkg));
  };
  for (const range of ["0.88.4-rc.0", "invalid"]) {
    setRange(range);
    assert.match(
      renderLibraryCheck(checkLibrary(directory)),
      /Warning: example declares react-native-roku peer/,
    );
    const result = libraryNativeModules(root);
    assert.equal(result.modules.length, 1);
    assert.deepEqual(result.warnings, [checkLibrary(directory).rendererPeer.warning]);
    assert.ok(result.warnings[0].includes(range));
  }
  pkg["react-native-roku"].binding = 1;
  setRange(version);
  const checked = checkLibrary(directory);
  assert.deepEqual(checked.rendererPeer, { binding: 1, version, range: version, optional: true });
  assert.match(renderLibraryCheck(checked), /optional peer/);
  assert.equal(libraryNativeModules(root).modules.length, 1);
  for (const level of [2, null, "1"]) {
    pkg["react-native-roku"].binding = level;
    setRange(version);
    assert.throws(() => checkLibrary(directory), /unsupported Roku binding level/);
    assert.throws(() => libraryNativeModules(root), /unsupported Roku binding level/);
  }
});

test("duplicate native providers stop registration even with mismatched peers", (t) => {
  const pkg = (range) =>
    JSON.stringify({
      name: "other",
      peerDependencies: { "react-native-roku": range },
      "react-native-roku": { entry: "./index.js" },
    });
  const root = app(
    t,
    {
      "node_modules/other/package.json": pkg("^1.0.0"),
      "node_modules/other/index.js": "export default 1",
      "node_modules/ui/package.json": JSON.stringify({ dependencies: { other: "*" } }),
      "node_modules/ui/node_modules/other/package.json": pkg("*"),
      "node_modules/ui/node_modules/other/index.js": "export default 2",
    },
    { other: "*", ui: "*" },
  );
  assert.throws(() => libraryNativeModules(root), /Multiple installed copies.*other/);
});

test("both bundlers honor package declarations without including local environment files", async (t) => {
  const root = app(
    t,
    {
      "node_modules/fixture-config/package.json": JSON.stringify({
        name: "fixture-config",
        "react-native-roku": { entry: "./roku.js" },
      }),
      "node_modules/fixture-config/roku.js": 'export default "declared-entry";',
      ".env": "SAMPLE=must-not-bundle",
      "App.js": 'import config from "fixture-config";globalThis.result = config;',
    },
    { "fixture-config": "*" },
  );
  const metro = withRoku({ projectRoot: root, resolver: {} }).resolver;
  assert.equal(
    metro.resolveRequest({ originModulePath: resolve(root, "App.js") }, "fixture-config", "roku")
      .filePath,
    resolve(root, "node_modules/fixture-config/roku.js"),
  );
  const output = await build({
    entryPoints: [resolve(root, "App.js")],
    write: false,
    bundle: true,
    plugins: [rokuPlugin({ root })],
  });
  assert.match(output.outputFiles[0].text, /declared-entry/);
  assert.doesNotMatch(output.outputFiles[0].text, /must-not-bundle/);
});

test("a companion cannot reassign a different installed copy's entry in either dependency order", (t) => {
  for (const names of [
    ["widget", "helper"],
    ["helper", "widget"],
  ]) {
    const root = app(
      t,
      {
        "node_modules/widget/package.json": JSON.stringify({
          name: "widget",
          version: "2.0.0",
          "react-native-roku": { entry: "./roku.js" },
        }),
        "node_modules/widget/roku.js": "export default 2",
        "node_modules/helper/package.json": JSON.stringify({
          name: "helper",
          dependencies: { widget: "1" },
          "react-native-roku": { for: "widget", setup: "./setup.js" },
        }),
        "node_modules/helper/setup.js": "export default () => {}",
        "node_modules/helper/node_modules/widget/package.json": JSON.stringify({
          name: "widget",
          version: "1.0.0",
        }),
      },
      Object.fromEntries(names.map((name) => [name, "*"])),
    );
    assert.throws(() => libraryNativeModules(root), /Multiple installed copies of widget/);
  }
});

test("linked providers select native siblings in both frontends without affecting nested dependencies", async (t) => {
  for (const native of [true, false]) {
    const root = app(
      t,
      {
        "packages/widget/package.json": JSON.stringify({
          name: "widget",
          main: "index.js",
          "react-native-roku": {
            nativeModules: { Widget: "./module.js" },
            ...(!native ? { nativeFiles: false } : {}),
          },
        }),
        "packages/widget/index.js": 'export { default } from "./impl"',
        "packages/widget/impl.js": 'export default "plain-widget"',
        "packages/widget/impl.native.js": 'export default "native-widget"',
        "packages/widget/module.js": "export default () => ({})",
        "packages/widget/node_modules/other/impl.js": "export default 1",
        "packages/widget/node_modules/other/impl.native.js": "export default 2",
      },
      { widget: "*" },
    );
    const directory = resolve(root, "packages/widget");
    mkdirSync(resolve(root, "node_modules"));
    symlinkSync(directory, resolve(root, "node_modules/widget"), "dir");
    const plan = libraryNativeModules(root);
    const result = await bundle(root, 'import widget from "widget";console.log(widget)', plan);
    assert.match(result, native ? /native-widget/ : /plain-widget/);
    const metro = withRoku({ projectRoot: root }, { library: plan }).resolver.resolveRequest;
    const from = (dir) =>
      metro(
        {
          originModulePath: resolve(dir, "index.js"),
          resolveRequest: () => ({ type: "sourceFile", filePath: resolve(dir, "impl.js") }),
        },
        "./impl",
        "roku",
      ).filePath;
    assert.equal(from(directory), resolve(directory, native ? "impl.native.js" : "impl.js"));
    const nested = resolve(directory, "node_modules/other");
    assert.equal(from(nested), resolve(nested, "impl.js"));
  }
});

test("the app can choose a companion over a library for one name in either discovery order", (t) => {
  const spec = { nativeModules: declared, nativeComponents: declared };
  for (const dependencies of [bothInstalled, { [companionName]: "1", [storage]: "2" }]) {
    const root = app(
      t,
      {
        ...library(storage, declared),
        [`node_modules/${storage}/package.json`]: JSON.stringify({
          name: storage,
          "react-native-roku": spec,
        }),
        ...companion({ binding: 1, libraries: { [storage]: spec } }),
      },
      dependencies,
    );
    const initial = libraryNativeModules(root);
    assert.equal(initial.modules[0].package, storage);
    assert.equal(initial.components[0].package, storage);
    assert.ok(initial.warnings[0].includes("Selected " + storage));
    const select = (provider) =>
      writeFileSync(
        resolve(root, "roku.config.json"),
        JSON.stringify({ nativeProviders: { nativeModules: { RNCAsyncStorage: provider } } }),
      );
    select(companionName);
    const result = libraryNativeModules(root);
    assert.equal(result.modules[0].package, companionName);
    assert.equal(result.components[0].package, storage);
    assert.ok(result.warnings[0].includes("Selected " + companionName));
    select("missing");
    assert.throws(() => libraryNativeModules(root), /does not supply this name/);
  }
});

test("the author check recommends optional target peers on the tested minor", (t) => {
  const root = app(t, companion(serves));
  const directory = resolve(root, "node_modules", companionName);
  const file = resolve(directory, "package.json");
  const pkg = JSON.parse(readFileSync(file));
  const report = () => renderLibraryCheck(checkLibrary(directory));
  assert.match(report(), /optional peer with a tilde range/);
  pkg.peerDependencies = { [storage]: "~2.2.0" };
  pkg.peerDependenciesMeta = { [storage]: { optional: true } };
  writeFileSync(file, JSON.stringify(pkg));
  assert.doesNotMatch(report(), /optional peer with a tilde range/);
});

test("a binding warns once for each renderer import outside its stable contract", (t) => {
  const root = app(
    t,
    {
      "node_modules/captions/package.json": JSON.stringify({
        name: "captions",
        version: "1.0.0",
        "react-native-roku": {
          nativeModules: { Caption: "./module.js" },
          nativeComponents: { CaptionView: "./view.js" },
          setup: "./setup.js",
        },
      }),
      "node_modules/captions/module.js":
        'import "react-native-roku/native"; export * from "./helper";',
      "node_modules/captions/helper.ts":
        'import "./module"; import type { T } from "react-native-roku/media";',
      "node_modules/captions/view.js": 'require("react-native-roku/crypto");',
      "node_modules/captions/setup.js": 'import("react-native-roku/crypto");',
      "node_modules/captions/not-used.js": 'import "react-native-roku/services";',
    },
    { captions: "1" },
  );
  const plan = libraryNativeModules(root);
  assert.equal(plan.modules.length, 1);
  const warnings = plan.warnings.filter((line) => line.includes("outside the binding"));
  assert.equal(warnings.length, 2);
  assert.match(
    warnings.join("\n"),
    /helper.ts.*react-native-roku\/media.*docs\/library-support.md/,
  );
  assert.match(warnings.join("\n"), /setup.js.*react-native-roku\/crypto/);
});

test("the renderer peer must cover the first version of a name imported through a binding helper", (t) => {
  const manifest = (range) =>
    JSON.stringify({
      name: "captions",
      version: "1.0.0",
      peerDependencies: { "react-native-roku": range },
      "react-native-roku": { binding: 1, nativeModules: { Caption: "./module.ts" } },
    });
  const file = "node_modules/captions/package.json";
  const root = app(
    t,
    {
      [file]: manifest(">=0.88.4-rc.0 <0.89.0-0"),
      "node_modules/captions/module.ts": 'export { default } from "./helper";',
      "node_modules/captions/helper.ts":
        'import type {SceneGraphVideoRef as Ref} from "react-native-roku/primitives"; export default () => ({});',
    },
    { captions: "1" },
  );
  assert.throws(
    () => libraryNativeModules(root),
    /helper.ts.*SceneGraphVideoRef.*first available in 0.88.4-rc.1.*earlier/,
  );
  writeFileSync(resolve(root, file), manifest(">=0.88.4-rc.1 <0.89.0-0"));
  assert.equal(libraryNativeModules(root).modules.length, 1);
});

test("only an explicit binding key sets the minimum for providers with older imports", (t) => {
  const root = app(t, library("example", declared), { example: "*" });
  const directory = resolve(root, "node_modules/example");
  const file = resolve(directory, "package.json");
  const pkg = JSON.parse(readFileSync(file));
  function setPeer(range) {
    pkg.peerDependencies = { "react-native-roku": range };
    writeFileSync(file, JSON.stringify(pkg));
  }
  setPeer(">=0.88.4-rc.0 <0.89.0-0");
  assert.equal(libraryNativeModules(root).modules.length, 1);
  pkg["react-native-roku"].binding = 1;
  for (const range of [">=0.88.4-rc.0 <0.89.0-0", "0.88.4-rc.0 || >=0.88.4-rc.1", "*", ""]) {
    setPeer(range);
    for (const check of [() => libraryNativeModules(root), () => checkLibrary(directory)])
      assert.throws(check, /binding level 1.*0.88.4-rc.1.*earlier/);
  }
  setPeer(">=0.88.4-rc.1 <0.89.0-0");
  assert.equal(libraryNativeModules(root).modules.length, 1);
  assert.equal(checkLibrary(directory).rendererPeer.binding, 1);
});

test("a new field raises the peer only for bindings using the field, including spread helpers", (t) => {
  const write = (name, source) =>
    writeFileSync(resolve(root, "node_modules/fixture", name), source);
  const manifest = (peer) =>
    JSON.stringify({
      name: "fixture",
      peerDependencies: { "react-native-roku": peer },
      "react-native-roku": { binding: 1, nativeComponents: { Movie: "./view.tsx" } },
    });
  const root = app(
    t,
    {
      "node_modules/fixture/package.json": manifest(">=0.88.4-rc.1"),
      "node_modules/fixture/view.tsx":
        'import {SceneGraphVideo as Movie} from "react-native-roku/primitives"; import {src} from "./source"; export default () => <Movie source={{...src}}/>;',
      "node_modules/fixture/source.ts":
        'const title = "drmParams"; export const src = {uri: "pkg:/maxBandwidth.mp4",format:"mp4",title}; // subtitleTracks',
    },
    { fixture: "*" },
  );
  assert.equal(libraryNativeModules(root).components.length, 1);
  for (const [key, source] of [
    ["drmParams", 'export const src = {drmParams: {keySystem:"widevine"}}'],
    ["maxBandwidth", "export const src = {maxBandwidth: 512}"],
    ["minBandwidth", "const minBandwidth = 1; export const src = {minBandwidth}"],
    ["subtitleTracks", 'export const src = {["subtitleTracks"]: []}'],
    ["maxBandwidth", 'const src={}; src["maxBandwidth"] = 1; export {src}'],
    ["maxBandwidth", 'const src={}; src[("maxBandwidth" as const)] = 1; export {src}'],
    ["drmParams", 'const key="drmParams" as const, alias=key; export const src = {[alias]:value}'],
    ["minBandwidth", 'const key="minBandwidth"; export const src={}; src[key] = 1;'],
    ["minBandwidth", "const src={}; src.minBandwidth = 1; export {src}"],
    ["subtitleTracks", "const {subtitleTracks: tracks} = options; export const src = {}"],
  ]) {
    write("source.ts", source);
    assert.throws(
      () => libraryNativeModules(root),
      new RegExp("source.ts.*SceneGraphVideo field " + key + ".*first available in 0.88.4-rc.2"),
    );
  }
  write("package.json", manifest(">=0.88.4-rc.2 <0.89.0-0"));
  assert.equal(libraryNativeModules(root).components.length, 1);
});
