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
import { rokuBuildProfile } from "./environment.mjs";
import { rokuPlugin } from "./esbuild.mjs";
import { inlineExpoOs } from "./expoPlatformName.mjs";
import { ensureAppLinks } from "../scripts/lab/app.mjs";
import {
  keptAdaptersMessage,
  libraryFilesMessages,
  libraryNativeModules,
  nativeModuleRegistrations,
  nativeModulesMessage,
  nativeSetupRegistrations,
  readKeptAdapters,
} from "./libraryNativeModules.mjs";
import { prepareRokuProject } from "./project.mjs";
import { libraryFileOverlay, resolveRokuRelative } from "./resolution.mjs";

const require = createRequire(import.meta.url);
const { withRoku } = require("./metro.cjs");

// Companions that serve several libraries (`libraries`), setup files, names declared absent,
// library files a companion replaces (`files`) and `nativeFiles: false`. The single-library
// forms are in libraryNativeModules.test.mjs.

/** A temporary app. `files` are paths in the app; the directory is removed after the test. */
function app(t, files, dependencies = {}) {
  const root = realpathSync(mkdtempSync(resolve(tmpdir(), "rnr-library-companions-")));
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
/** An installed library whose real JavaScript has a web file and a React Native file. */
function gradientLibrary(name = "lib-gradient", version = "3.1.0") {
  const base = `node_modules/${name}`;
  return {
    [`${base}/package.json`]: JSON.stringify({ name, version, main: "build/index.js" }),
    [`${base}/build/index.js`]: `export { gradient } from "./NativeGradient";\n`,
    [`${base}/build/NativeGradient.js`]: `export const gradient = "library-web-gradient";\n`,
    [`${base}/build/NativeGradient.native.js`]: `export const gradient = "library-native-gradient";\n`,
    [`${base}/build/Other.js`]: `export const other = "library-other";\n`,
  };
}
const sourceOf = (marker) => `export const gradient = "${marker}";\n`;
/** An installed companion: package.json and its Roku files. */
function companionPackage(roku, { name = "companion-x", version = "0.1.0", peers, extra } = {}) {
  const base = `node_modules/${name}`;
  return {
    [`${base}/package.json`]: JSON.stringify({
      name,
      version,
      ...(peers ? { peerDependencies: peers } : {}),
      "react-native-roku": roku,
    }),
    [`${base}/roku/Module.ts`]: "export default () => ({ marker: 'companion-module' });\n",
    [`${base}/roku/Gradient.ts`]: sourceOf("companion-gradient"),
    [`${base}/roku/setup.ts`]: "export default () => { console.log('companion-setup'); };\n",
    ...extra,
  };
}
const installedGradient = { "lib-gradient": "1", "companion-x": "1" };
const read = (root) => libraryNativeModules(root);
const modulesOf = (result) =>
  result.modules.map(({ name, absent, package: owner, for: library }) => ({
    name,
    absent: Boolean(absent),
    owner,
    library: library?.name,
  }));

test("`libraries` with one section means the same as `for` with the keys beside it", (t) => {
  const section = { nativeModules: { Module: "./roku/Module.ts", Probed: null } };
  const withFor = app(
    t,
    { ...gradientLibrary(), ...companionPackage({ for: "lib-gradient", ...section }) },
    { "lib-gradient": "1", "companion-x": "1" },
  );
  const withLibraries = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage({ libraries: { "lib-gradient": section } }),
    },
    { "lib-gradient": "1", "companion-x": "1" },
  );
  const shape = (root) => {
    const result = read(root);
    return {
      modules: modulesOf(result),
      message: nativeModulesMessage(result.modules, result.components),
      packages: [...result.packages].sort(),
      warnings: result.warnings,
      registrations: nativeModuleRegistrations(result.modules).map((line) =>
        line.replace(root, "<root>"),
      ),
    };
  };
  assert.deepEqual(shape(withFor), shape(withLibraries));
  assert.deepEqual(shape(withLibraries).modules, [
    { name: "Module", absent: false, owner: "companion-x", library: "lib-gradient" },
    { name: "Probed", absent: true, owner: "companion-x", library: "lib-gradient" },
  ]);
  assert.equal(
    shape(withLibraries).message,
    "Native modules from installed libraries: Module, Probed (absent) (companion-x@0.1.0 for lib-gradient@3.1.0).",
  );
});

test("`for` and `libraries` together stop the build", (t) => {
  const root = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage({
        for: "lib-gradient",
        libraries: { "lib-gradient": { nativeModules: { Module: "./roku/Module.ts" } } },
      }),
    },
    { "lib-gradient": "1", "companion-x": "1" },
  );
  assert.throws(
    () => read(root),
    /node_modules\/companion-x\/package\.json: "react-native-roku" has both "for" and "libraries"\. Use "for" for one library, or "libraries" with one section for each library, not both\./,
  );
});

test("a section serves the libraries that are installed, and the others contribute nothing", (t) => {
  const roku = {
    libraries: {
      "lib-a": { nativeModules: { ModuleA: "./roku/Module.ts" }, setup: "./roku/setup.ts" },
      "lib-b": { nativeModules: { ModuleB: "./roku/Module.ts" } },
      "lib-c": { files: { "build/NativeGradient": "./roku/Gradient.ts" } },
    },
  };
  const files = { ...gradientLibrary("lib-a"), ...companionPackage(roku) };
  const both = app(t, files, { "lib-a": "1", "companion-x": "1" });
  const result = read(both);
  assert.deepEqual(
    modulesOf(result).map(({ name, library }) => [name, library]),
    [["ModuleA", "lib-a"]],
  );
  // lib-b and lib-c are not installed, so their sections add nothing.
  assert.deepEqual([...result.packages].sort(), ["companion-x", "lib-a"]);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(
    result.setups.map(({ package: owner, library }) => [owner, library]),
    [["companion-x", "lib-a"]],
  );
  assert.deepEqual(result.overlays, []);

  const third = app(
    t,
    { ...files, ...gradientLibrary("lib-c") },
    { "lib-a": "1", "lib-c": "1", "companion-x": "1" },
  );
  assert.deepEqual(
    read(third).overlays.map(({ library, key }) => [library, key]),
    [["lib-c", "build/NativeGradient"]],
  );
  assert.deepEqual([...read(third).packages].sort(), ["companion-x", "lib-a", "lib-c"]);
});

test("a companion none of whose libraries is installed says so once, naming them", (t) => {
  const roku = {
    libraries: {
      "lib-a": { nativeModules: { ModuleA: "./roku/Module.ts" } },
      "lib-b": { nativeModules: { ModuleB: "./roku/Module.ts" } },
      "lib-c": { setup: "./roku/setup.ts" },
    },
  };
  const root = app(t, companionPackage(roku), { "companion-x": "1" });
  const result = read(root);
  assert.deepEqual(result.warnings, [
    "companion-x supplies Roku support for lib-a, lib-b and lib-c, none of which this app installs, so it is not used.",
  ]);
  assert.deepEqual(result.modules, []);
  assert.deepEqual(result.setups, []);
  assert.equal(result.packages.size, 0);
  assert.equal(result.wantsAppManifest, false);

  const one = app(t, companionPackage({ libraries: { "lib-a": { setup: "./roku/setup.ts" } } }), {
    "companion-x": "1",
  });
  assert.deepEqual(read(one).warnings, [
    "companion-x supplies Roku support for lib-a, which this app does not install, so it is not used.",
  ]);
});

test("the peer range is checked for each installed library, with today's text", (t) => {
  const roku = {
    libraries: {
      "lib-a": { setup: "./roku/setup.ts" },
      "lib-b": { setup: "./roku/setup.ts" },
      "lib-c": { setup: "./roku/setup.ts" },
    },
  };
  const root = app(
    t,
    {
      ...gradientLibrary("lib-a", "2.5.0"),
      ...gradientLibrary("lib-b", "4.0.0"),
      ...companionPackage(roku, { peers: { "lib-a": "^2.1.0", "lib-b": "^3.0.0", "lib-c": "^1" } }),
    },
    { "lib-a": "1", "lib-b": "1", "companion-x": "1" },
  );
  assert.deepEqual(read(root).warnings, [
    "companion-x@0.1.0 was tested with lib-b ^3.0.0, and 4.0.0 is installed. Its Roku support may be incomplete.",
  ]);
});

test("a library can provide its own native names, setup and file replacements", (t) => {
  const own = (roku) => app(t, companionPackage(roku, { name: "own-lib" }), { "own-lib": "1" });
  const result = read(
    own({ nativeModules: { Module: "./roku/Module.ts", Gone: null }, setup: "./roku/setup.ts" }),
  );
  assert.deepEqual(
    modulesOf(result).map(({ name, absent }) => [name, absent]),
    [
      ["Gone", true],
      ["Module", false],
    ],
  );
  assert.deepEqual(
    result.setups.map(({ package: owner, library }) => [owner, library]),
    [["own-lib", ""]],
  );
  assert.throws(
    () => read(own({ files: { "build/X": "./roku/Gradient.ts" } })),
    /names no file of own-lib@0.1.0/,
  );
  const ownFiles = read(
    own({ nativeFiles: false, files: { "roku/Module": "./roku/Gradient.ts" } }),
  );
  assert.equal(ownFiles.overlays[0].library, "own-lib");
  assert.ok(ownFiles.packages.has("own-lib"));
  assert.ok(!ownFiles.nativeFirst.has("own-lib"));
  assert.throws(() => read(own({ unrecognized: true })), /unknown key "unrecognized"/);
});

test("a section with none of the keys, or with an unknown key, stops the build and says which", (t) => {
  const failing = (roku) => {
    const root = app(t, { ...gradientLibrary(), ...companionPackage(roku) }, installedGradient);
    return () => read(root);
  };
  assert.throws(
    failing({ libraries: { "lib-gradient": {} } }),
    /"react-native-roku\.libraries\.lib-gradient" declares nothing\. Add at least one of "nativeModules", "nativeComponents", "setup", "files", "nativeFiles", "appManifest", "entry", "subpaths"\./,
  );
  // The section is checked even when its library is not installed.
  assert.throws(
    failing({ libraries: { "not-installed": {} } }),
    /"react-native-roku\.libraries\.not-installed" declares nothing/,
  );
  assert.throws(
    failing({ libraries: { "lib-gradient": { nativeModule: { A: "./roku/Module.ts" } } } }),
    /"react-native-roku\.libraries\.lib-gradient" has the unknown key "nativeModule"\. The keys are "nativeModules", "nativeComponents", "setup", "files", "nativeFiles", "appManifest", "entry", "subpaths"\. A package written for a newer react-native-roku may use keys this version does not know\./,
  );
  assert.throws(
    failing({ for: "lib-gradient", nativeModules: { A: "./roku/Module.ts" }, setups: "./x.ts" }),
    /"react-native-roku" has the unknown key "setups"/,
  );
  assert.throws(
    failing({ for: "lib-gradient", nativeFiles: true }),
    /"react-native-roku\.nativeFiles" must be false or left out; got true\. A library that is supplied uses its \.native files unless this is false\./,
  );
  assert.throws(
    failing({ libraries: { "lib-gradient": { nativeFiles: "no" } } }),
    /"react-native-roku\.libraries\.lib-gradient\.nativeFiles" must be false or left out; got "no"/,
  );
  assert.throws(
    failing({ for: "lib-gradient" }),
    /"react-native-roku\.for" names lib-gradient, but the package declares no "nativeModules" or "nativeComponents" \(nor "setup", "files", "nativeFiles", "appManifest", "entry", "subpaths"\)\. Declare at least one of them\./,
  );
  for (const bad of [[], {}, "lib", null])
    assert.throws(
      failing({ libraries: bad }),
      /"react-native-roku\.libraries" must map library names to a section each, for example/,
    );
  assert.throws(
    failing({ libraries: { "lib-gradient": "./roku/setup.ts" } }),
    /"react-native-roku\.libraries\.lib-gradient" must be a section with "nativeModules"/,
  );
  assert.throws(
    failing({ libraries: { "lib-gradient": { setup: "./roku/setup.ts" } }, nativeModules: {} }),
    /"react-native-roku" has the unknown key "nativeModules"\. Put it inside a section of "libraries"\./,
  );
  assert.throws(
    failing({ libraries: { "lib-gradient": { setup: "roku/setup.ts" } } }),
    /"react-native-roku\.libraries\.lib-gradient\.setup" must be a path in the package starting with "\.\/"; got "roku\/setup\.ts"/,
  );
  assert.throws(
    failing({ libraries: { "lib-gradient": { setup: "./roku/missing.ts" } } }),
    /"react-native-roku\.libraries\.lib-gradient\.setup" points to \.\/roku\/missing\.ts, which is not a file inside the package/,
  );
  assert.throws(
    failing({ libraries: { "lib-gradient": { nativeComponents: { View: null } } } }),
    /"react-native-roku\.libraries\.lib-gradient\.nativeComponents\.View" must be a path in the package starting with "\.\/"; got null/,
  );
  assert.throws(
    failing({ libraries: { "lib-gradient": { files: ["./roku/Gradient.ts"] } } }),
    /"react-native-roku\.libraries\.lib-gradient\.files" must map paths inside lib-gradient to files in the package/,
  );
});

test("a name declared absent is dropped silently when a real declaration or built-in has it", (t) => {
  const roku = (nativeModules) => ({ libraries: { "lib-gradient": { nativeModules } } });
  const real = {
    "node_modules/real-lib/package.json": JSON.stringify({
      name: "real-lib",
      version: "1.0.0",
      "react-native-roku": { nativeModules: { Probed: "./roku/Module.ts" } },
    }),
    "node_modules/real-lib/roku/Module.ts": "export default () => ({});\n",
  };
  const absentOnly = app(
    t,
    { ...gradientLibrary(), ...companionPackage(roku({ Probed: null, Other: null })) },
    { "lib-gradient": "1", "companion-x": "1" },
  );
  assert.deepEqual(
    modulesOf(read(absentOnly)).map(({ name, absent }) => [name, absent]),
    [
      ["Other", true],
      ["Probed", true],
    ],
  );
  assert.deepEqual(nativeModuleRegistrations(read(absentOnly).modules), [
    'import { declareNativeModuleAbsent } from "react-native-roku/native";',
    'declareNativeModuleAbsent("Other");',
    'declareNativeModuleAbsent("Probed");',
  ]);

  // A real declaration elsewhere wins, whichever package comes first, with no error or warning.
  for (const dependencies of [
    { "lib-gradient": "1", "companion-x": "1", "real-lib": "1" },
    { "real-lib": "1", "lib-gradient": "1", "companion-x": "1" },
  ]) {
    const both = app(
      t,
      { ...gradientLibrary(), ...companionPackage(roku({ Probed: null, Other: null })), ...real },
      dependencies,
    );
    const result = read(both);
    assert.deepEqual(
      modulesOf(result).map(({ name, absent, owner }) => [name, absent, owner]),
      [
        ["Other", true, "companion-x"],
        ["Probed", false, "real-lib"],
      ],
    );
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(
      nativeModuleRegistrations(result.modules).map((line) => line.replace(both, "<root>")),
      [
        'import { declareNativeModuleAbsent, registerNativeModule } from "react-native-roku/native";',
        'registerNativeModule("Probed", (platform) => require("<root>/node_modules/real-lib/roku/Module.ts").default(platform));',
        'declareNativeModuleAbsent("Other");',
      ],
    );
  }

  // Two packages that both declare a name absent do not clash.
  const twice = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(roku({ Probed: null })),
      ...companionPackage(roku({ Probed: null }), { name: "companion-y" }),
    },
    { "lib-gradient": "1", "companion-x": "1", "companion-y": "1" },
  );
  assert.deepEqual(
    modulesOf(read(twice)).map(({ name }) => name),
    ["Probed"],
  );

  // Installing a library without declarations cannot override an explicit absence.
  const builtIn = app(
    t,
    {
      ...gradientLibrary(),
      ...gradientLibrary("react-native-fs"),
      ...companionPackage(roku({ RNFSManager: null })),
    },
    { "lib-gradient": "1", "react-native-fs": "1", "companion-x": "1" },
  );
  assert.deepEqual(
    read(builtIn).modules.map(({ name, absent }) => [name, absent]),
    [["RNFSManager", true]],
  );
});

test("a name declared real twice by one package still clashes", (t) => {
  const roku = {
    libraries: {
      "lib-a": { nativeModules: { Module: "./roku/Module.ts" } },
      "lib-b": { nativeModules: { Module: "./roku/Module.ts" } },
    },
  };
  const root = app(
    t,
    { ...gradientLibrary("lib-a"), ...gradientLibrary("lib-b"), ...companionPackage(roku) },
    { "lib-a": "1", "lib-b": "1", "companion-x": "1" },
  );
  assert.throws(
    () => read(root),
    /The native module "Module" is declared twice by companion-x\. Only one installed library can supply a native module of one name\./,
  );
});

test("setup files are listed once each, ordered by package name then library name", (t) => {
  const setupOnly = (...libs) => ({
    libraries: Object.fromEntries(libs.map((lib) => [lib, { setup: "./roku/setup.ts" }])),
  });
  const root = app(
    t,
    {
      ...gradientLibrary("lib-a"),
      ...gradientLibrary("lib-b"),
      ...gradientLibrary("lib-c"),
      ...companionPackage(setupOnly("lib-c", "lib-a"), { name: "z-companion" }),
      ...companionPackage(setupOnly("lib-b", "lib-a"), { name: "b-companion" }),
    },
    { "z-companion": "1", "lib-a": "1", "lib-b": "1", "lib-c": "1", "b-companion": "1" },
  );
  const { setups } = read(root);
  assert.deepEqual(
    setups.map(({ package: owner, library }) => `${owner} ${library}`),
    ["b-companion lib-a", "b-companion lib-b", "z-companion lib-a", "z-companion lib-c"],
  );
  const lines = nativeSetupRegistrations(setups).map((line) => line.replace(root, "<root>"));
  assert.deepEqual(lines, [
    'import { runNativeSetup } from "react-native-roku/native";',
    'runNativeSetup("b-companion for lib-a", () => require("<root>/node_modules/b-companion/roku/setup.ts").default);',
    'runNativeSetup("b-companion for lib-b", () => require("<root>/node_modules/b-companion/roku/setup.ts").default);',
    'runNativeSetup("z-companion for lib-a", () => require("<root>/node_modules/z-companion/roku/setup.ts").default);',
    'runNativeSetup("z-companion for lib-c", () => require("<root>/node_modules/z-companion/roku/setup.ts").default);',
  ]);
  assert.deepEqual(nativeSetupRegistrations([]), []);
  assert.deepEqual(nativeSetupRegistrations([], { name: "x" }), [
    'import { provideAppManifest } from "react-native-roku/native";',
    'provideAppManifest(() => JSON.parse("{\\"name\\":\\"x\\"}"));',
  ]);
  // Asked for by a declaration, in an app that has no config: the answer is a real null.
  assert.deepEqual(nativeSetupRegistrations([], null), [
    'import { provideAppManifest } from "react-native-roku/native";',
    "provideAppManifest(() => null);",
  ]);
});

test("the app's config is wanted only when an applied declaration says appManifest: true", (t) => {
  const section = { setup: "./roku/setup.ts" };
  const reads = "export default (p) => p.appManifest;\n";
  // Reading it in a file is not enough: the declaration has to say so.
  const quiet = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(
        { libraries: { "lib-gradient": section } },
        { extra: { "node_modules/companion-x/roku/setup.ts": reads } },
      ),
    },
    { "lib-gradient": "1", "companion-x": "1" },
  );
  assert.equal(read(quiet).wantsAppManifest, false);
  const declared = { libraries: { "lib-gradient": { ...section, appManifest: true } } };
  const wanted = app(
    t,
    { ...gradientLibrary(), ...companionPackage(declared) },
    { "lib-gradient": "1", "companion-x": "1" },
  );
  assert.equal(read(wanted).wantsAppManifest, true);
  // The same with "for", and for a package that declares for itself.
  const sugar = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage({ for: "lib-gradient", ...section, appManifest: true }),
    },
    { "lib-gradient": "1", "companion-x": "1" },
  );
  assert.equal(read(sugar).wantsAppManifest, true);
  // A section whose library is not installed does not count.
  const notInstalled = app(t, companionPackage(declared), { "companion-x": "1" });
  assert.equal(read(notInstalled).wantsAppManifest, false);
  // Anything but true is a mistake and stops the build.
  const wrong = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage({ libraries: { "lib-gradient": { ...section, appManifest: "yes" } } }),
    },
    { "lib-gradient": "1", "companion-x": "1" },
  );
  assert.throws(
    () => read(wrong),
    /"react-native-roku\.libraries\.lib-gradient\.appManifest" must be true or left out; got "yes"\./,
  );
});

// Files a companion supplies in place of a library's own.

const filesRoku = (files, extra = {}) => ({
  libraries: { "lib-gradient": { files, ...extra } },
});

test("files names a library file by its path without platform suffix or extension", (t) => {
  const root = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(filesRoku({ "build/NativeGradient": "./roku/Gradient.ts" })),
    },
    installedGradient,
  );
  const result = read(root);
  assert.deepEqual(
    result.overlays.map(({ libraryRoot, key, file, package: owner, library, version }) => ({
      libraryRoot,
      key,
      file,
      owner,
      library,
      version,
    })),
    [
      {
        libraryRoot: resolve(root, "node_modules/lib-gradient"),
        key: "build/NativeGradient",
        file: resolve(root, "node_modules/companion-x/roku/Gradient.ts"),
        owner: "companion-x",
        library: "lib-gradient",
        version: "0.1.0",
      },
    ],
  );
  assert.deepEqual([...result.packages].sort(), ["companion-x", "lib-gradient"]);
  assert.deepEqual(result.modules, []);
  assert.deepEqual(libraryFilesMessages(result.overlays), [
    "1 file of lib-gradient comes from companion-x@0.1.0.",
  ]);
  assert.deepEqual(libraryFilesMessages([]), []);
  assert.deepEqual(
    libraryFilesMessages([
      ...result.overlays,
      { ...result.overlays[0], key: "build/Other" },
      { ...result.overlays[0], library: "lib-b" },
    ]),
    [
      "2 files of lib-gradient come from companion-x@0.1.0.",
      "1 file of lib-b comes from companion-x@0.1.0.",
    ],
  );
  // A key can match any platform variant: only an .android file is enough.
  const variant = app(
    t,
    {
      ...gradientLibrary(),
      "node_modules/lib-gradient/build/OnlyAndroid.android.tsx": "export {};\n",
      ...companionPackage(filesRoku({ "build/OnlyAndroid": "./roku/Gradient.ts" })),
    },
    installedGradient,
  );
  assert.equal(read(variant).overlays.length, 1);
});

test("a files key that matches no file of the installed library names companion, key, library and version", (t) => {
  const failing = (files, extra) => {
    const root = app(
      t,
      { ...gradientLibrary(), ...companionPackage(filesRoku(files), { extra }) },
      installedGradient,
    );
    return () => read(root);
  };
  assert.throws(
    failing({ "build/Moved": "./roku/Gradient.ts" }),
    /node_modules\/companion-x\/package\.json: "react-native-roku\.libraries\.lib-gradient\.files\.build\/Moved" names no file of lib-gradient@3\.1\.0, so companion-x@0\.1\.0 cannot replace it\. The key is a path inside the library without a platform suffix or extension, for example "build\/NativeLinearGradient"\. The installed version may have moved or renamed the file\./,
  );
  // An extension or platform suffix in the key matches nothing.
  assert.throws(
    failing({ "build/NativeGradient.js": "./roku/Gradient.ts" }),
    /names no file of lib-gradient@3\.1\.0/,
  );
  assert.throws(
    failing({ "build/NativeGradient.native": "./roku/Gradient.ts" }),
    /must be a path inside lib-gradient, relative to its folder, without a platform suffix or extension/,
  );
  for (const key of [
    "./build/NativeGradient",
    "/build/NativeGradient",
    "../x",
    "build/../x",
    "",
    "build\\x",
  ])
    assert.throws(
      failing({ [key]: "./roku/Gradient.ts" }),
      /must be a path inside lib-gradient, relative to its folder, without a platform suffix or extension/,
      JSON.stringify(key),
    );
  assert.throws(
    failing({ "build/NativeGradient": "roku/Gradient.ts" }),
    /files\.build\/NativeGradient" must be a path in the package starting with "\.\/"; got "roku\/Gradient\.ts"/,
  );
  assert.throws(
    failing({ "build/NativeGradient": "./roku/missing.ts" }),
    /files\.build\/NativeGradient" points to \.\/roku\/missing\.ts, which is not a file inside the package/,
  );
  assert.throws(
    failing(
      { "build/NativeGradient": "./../outside.ts" },
      { "node_modules/outside.ts": sourceOf("outside") },
    ),
    /which is not a file inside the package/,
  );
});

test("a link inside the companion cannot lead a replacement file out of it", (t) => {
  const root = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(filesRoku({ "build/NativeGradient": "./roku/Linked.ts" })),
      "elsewhere/Gradient.ts": sourceOf("elsewhere"),
    },
    installedGradient,
  );
  symlinkSync(
    resolve(root, "elsewhere/Gradient.ts"),
    resolve(root, "node_modules/companion-x/roku/Linked.ts"),
  );
  assert.throws(() => read(root), /which is not a file inside the package/);
});

test("two companions cannot replace one library file", (t) => {
  const files = { "build/NativeGradient": "./roku/Gradient.ts" };
  const root = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(filesRoku(files)),
      ...companionPackage(filesRoku(files), { name: "companion-y" }),
    },
    { ...installedGradient, "companion-y": "1" },
  );
  assert.throws(
    () => read(root),
    /The file "build\/NativeGradient" of lib-gradient is replaced by both companion-x and companion-y\. Only one companion can supply a file\./,
  );
});

test("the overlay function replaces a library file in any platform variant, and skips the replacement's own import", (t) => {
  assert.equal(libraryFileOverlay([]), undefined);
  assert.equal(libraryFileOverlay(undefined), undefined);
  const root = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(filesRoku({ "build/NativeGradient": "./roku/Gradient.ts" })),
    },
    installedGradient,
  );
  const [overlay] = read(root).overlays;
  const replace = libraryFileOverlay([overlay]);
  const lib = resolve(root, "node_modules/lib-gradient/build");
  for (const name of [
    "NativeGradient.js",
    "NativeGradient.native.js",
    "NativeGradient.roku.tsx",
    "NativeGradient.tv.ts",
    "NativeGradient.android.mjs",
    "NativeGradient.ios.cjs",
    "NativeGradient.web.jsx",
    "NativeGradient.json",
  ])
    assert.equal(replace(resolve(lib, name), "x.js"), overlay.file, name);
  for (const other of [
    "Other.js",
    "NativeGradient.css",
    "NativeGradientX.js",
    "sub/NativeGradient.js",
    "NativeGradient.d.ts.map",
  ])
    assert.equal(replace(resolve(lib, other), "x.js"), undefined, other);
  assert.equal(replace(resolve(root, "build/NativeGradient.js"), "x.js"), undefined);
  // The replacement may import the library's own file.
  assert.equal(replace(resolve(lib, "NativeGradient.js"), overlay.file), undefined);
});

test("the overlay finds a library reached through a link, as a workspace installs it", (t) => {
  const root = app(
    t,
    {
      ...gradientLibrary("real-lib-place"),
      ...companionPackage(filesRoku({ "build/NativeGradient": "./roku/Gradient.ts" })),
    },
    { "companion-x": "1" },
  );
  // node_modules/lib-gradient is a link to the real folder, which Node and esbuild resolve through.
  symlinkSync(
    resolve(root, "node_modules/real-lib-place"),
    resolve(root, "node_modules/lib-gradient"),
    "dir",
  );
  const [overlay] = read(root).overlays;
  const replace = libraryFileOverlay([overlay]);
  const real = realpathSync(
    resolve(root, "node_modules/lib-gradient/build/NativeGradient.native.js"),
  );
  assert.equal(replace(real, "x.js"), overlay.file);
  assert.equal(
    replace(resolve(root, "node_modules/lib-gradient/build/NativeGradient.js"), "x.js"),
    overlay.file,
  );
});

/** Bundles an app source like the Roku frontend does and returns the code. */
async function bundle(root, source, define = { __DEV__: "false" }) {
  const result = await build({
    stdin: { contents: source, resolveDir: root, loader: "ts" },
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: "esm",
    logLevel: "silent",
    define,
    plugins: [rokuPlugin({ root, generatedDirectory: resolve(root, ".generated") })],
  });
  return result.outputFiles[0].text;
}
const useGradient = `import { gradient } from "lib-gradient"; import { gradient as direct } from "lib-gradient/build/NativeGradient"; console.log(gradient, direct);`;

test("esbuild bundles the companion's file for a relative import and for a subpath import", async (t) => {
  const root = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(filesRoku({ "build/NativeGradient": "./roku/Gradient.ts" })),
    },
    installedGradient,
  );
  const code = await bundle(root, useGradient);
  assert.match(code, /companion-gradient/);
  assert.doesNotMatch(code, /library-web-gradient|library-native-gradient/);
  // Another file of the library is still the library's own.
  assert.match(
    await bundle(root, `import { other } from "lib-gradient/build/Other"; console.log(other);`),
    /library-other/,
  );
});

test("the replacement may import the library's own file, which is then bundled", async (t) => {
  const root = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(filesRoku({ "build/NativeGradient": "./roku/Wrapped.ts" }), {
        extra: {
          "node_modules/companion-x/roku/Wrapped.ts":
            'import { gradient as original } from "lib-gradient/build/NativeGradient"; export const gradient = "wrapped:" + original;\n',
        },
      }),
    },
    installedGradient,
  );
  const code = await bundle(
    root,
    `import { gradient } from "lib-gradient"; console.log(gradient);`,
  );
  assert.match(code, /wrapped:/);
  assert.match(code, /library-native-gradient/);
});

test("without the overlay the library's .native file is bundled, and nativeFiles: false keeps the usual order", async (t) => {
  const supplied = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage({ libraries: { "lib-gradient": { setup: "./roku/setup.ts" } } }),
    },
    installedGradient,
  );
  const withNative = await bundle(supplied, useGradient);
  assert.match(withNative, /library-native-gradient/);
  assert.doesNotMatch(withNative, /library-web-gradient/);

  const plain = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage({
        libraries: { "lib-gradient": { setup: "./roku/setup.ts", nativeFiles: false } },
      }),
    },
    installedGradient,
  );
  const result = read(plain);
  // Supplied (no adapter, no native warning) but not .native first.
  assert.ok(result.packages.has("lib-gradient"));
  assert.ok(!result.nativeFirst.has("lib-gradient"));
  assert.ok(result.nativeFirst.has("companion-x"));
  const code = await bundle(plain, useGradient);
  assert.match(code, /library-web-gradient/);
  assert.doesNotMatch(code, /library-native-gradient/);
  const importer = resolve(plain, "node_modules/lib-gradient/build/index.js");
  assert.equal(
    resolveRokuRelative(importer, "./NativeGradient", undefined, result.nativeFirst),
    resolve(plain, "node_modules/lib-gradient/build/NativeGradient.js"),
  );
  assert.equal(
    resolveRokuRelative(importer, "./NativeGradient", undefined, read(supplied).nativeFirst),
    // A second installation with the same name cannot inherit the first one's policy.
    resolve(plain, "node_modules/lib-gradient/build/NativeGradient.js"),
  );
  assert.equal(
    resolveRokuRelative(
      resolve(supplied, "node_modules/lib-gradient/build/index.js"),
      "./NativeGradient",
      undefined,
      read(supplied).nativeFirst,
    ),
    resolve(supplied, "node_modules/lib-gradient/build/NativeGradient.native.js"),
  );
  // With no nativeFiles key, nativeFirst is the supplied set itself.
  const suppliedResult = read(supplied);
  assert.equal(suppliedResult.nativeFirst, suppliedResult.packages);
});

test("Metro resolves the companion's file for a relative import and for a subpath import", (t) => {
  const root = app(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(filesRoku({ "build/NativeGradient": "./roku/Gradient.ts" })),
    },
    installedGradient,
  );
  const config = withRoku({ projectRoot: root, resolver: {} }, { root });
  const resolveFrom = (importer, name, platform = "roku") =>
    config.resolver.resolveRequest(
      {
        originModulePath: resolve(root, importer),
        resolveRequest: (_context, request) => ({
          type: "sourceFile",
          filePath: resolve(root, "node_modules", `${request}.js`),
        }),
      },
      name,
      platform,
    );
  const file = resolve(root, "node_modules/companion-x/roku/Gradient.ts");
  assert.equal(
    resolveFrom("node_modules/lib-gradient/build/index.js", "./NativeGradient").filePath,
    file,
  );
  assert.equal(resolveFrom("App.tsx", "lib-gradient/build/NativeGradient").filePath, file);
  assert.notEqual(resolveFrom("App.tsx", "lib-gradient/build/Other").filePath, file);
  // The replacement may import the library's own file.
  assert.notEqual(
    resolveFrom("node_modules/companion-x/roku/Gradient.ts", "lib-gradient/build/NativeGradient")
      .filePath,
    file,
  );
  // An app with no replaced files gets Metro's resolver as it was.
  const plainRoot = app(t, gradientLibrary(), { "lib-gradient": "1" });
  const plain = withRoku({ projectRoot: plainRoot, resolver: {} }, { root: plainRoot });
  assert.equal(Object.keys(plain.resolver).includes("resolveRequest"), true);
  assert.equal(plain.resolver.resolveRequest.length, 3);
});

test("migration: a supplied expo-constants is the real library in both bundlers, not the generated module", async (t) => {
  const library = "node_modules/expo-constants/build/Constants.js";
  const files = {
    "node_modules/expo-constants/package.json": JSON.stringify({
      name: "expo-constants",
      version: "58.0.0",
      main: "build/Constants.js",
    }),
    [library]: `export default "real-expo-constants";\n`,
    "app.json": JSON.stringify({ expo: { name: "Demo" } }),
  };
  const section = { nativeModules: { ExponentConstants: "./roku/Module.ts" } };
  const root = app(
    t,
    { ...files, ...companionPackage({ libraries: { "expo-constants": section } }) },
    { "expo-constants": "1", "companion-x": "1" },
  );
  assert.match(
    await bundle(root, `import Constants from "expo-constants"; console.log(Constants);`),
    /real-expo-constants/,
  );
  const metro = (appRoot) =>
    withRoku({ projectRoot: appRoot, resolver: {} }, { root: appRoot }).resolver.resolveRequest(
      {
        originModulePath: resolve(appRoot, "App.tsx"),
        resolveRequest: () => ({ type: "sourceFile", filePath: resolve(appRoot, library) }),
      },
      "expo-constants",
      "roku",
    ).filePath;
  assert.equal(metro(root), resolve(root, library));
  // The installed entry is the default. Request the old generated config explicitly.
  const plain = app(t, files, { "expo-constants": "1" });
  assert.equal(metro(plain), resolve(plain, library));
  writeFileSync(
    resolve(plain, "roku.config.json"),
    JSON.stringify({ keepAdapters: ["expo-constants"] }),
  );
  assert.notEqual(metro(plain), resolve(plain, library));
});

// Platform name for Expo's libraries.

test("process.env.EXPO_OS is the platform's name in the build, and costs nothing when unused", async (t) => {
  assert.equal(rokuBuildProfile("production").defines["process.env.EXPO_OS"], '"roku"');
  assert.equal(rokuBuildProfile("development").defines["process.env.EXPO_OS"], '"roku"');
  const root = app(t, {});
  const defines = rokuBuildProfile("production").defines;
  const code = await bundle(
    root,
    "console.log(process.env.EXPO_OS, typeof process.env.EXPO_OS, process.env.NODE_ENV);",
    defines,
  );
  assert.match(code, /console\.log\("roku", "string", "production"\)/);
  // An app that never writes it builds the same bytes with the define as without.
  const { "process.env.EXPO_OS": _, ...before } = defines;
  const source = "console.log(process.env.NODE_ENV, process.env);";
  assert.equal(await bundle(root, source, defines), await bundle(root, source, before));
  // Roku's Platform.OS is the same string.
  assert.match(
    readFileSync(
      resolve(dirname(new URL(import.meta.url).pathname), "../src/react-native/environment.ts"),
      "utf8",
    ),
    /OS: "roku" as const/,
  );
});

test("Metro's transformer inlines process.env.EXPO_OS and leaves other source as it was", () => {
  assert.equal(
    inlineExpoOs("if (process.env.EXPO_OS === 'web') a(); const os = process.env.EXPO_OS;"),
    `if ("roku" === 'web') a(); const os = "roku";`,
  );
  const untouched = [
    "const a = 1;",
    "myprocess.env.EXPO_OS",
    "x.process.env.EXPO_OS",
    "process.env.EXPO_OS_OTHER",
    "'process.env.EXPO_OS'",
    "process.env.EXPO_OS = 'x'",
    "process.env.NODE_ENV",
  ];
  for (const source of untouched) assert.equal(inlineExpoOs(source), source, source);
});

// The generated entry and the bundle.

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
      "App.tsx": "export default () => 'app';\n",
      ...files,
    },
    dependencies,
  );
  ensureAppLinks(root);
  const result = await prepareRokuProject(root);
  return {
    root,
    result,
    entry: readFileSync(resolve(result.generated, "application-entry.ts"), "utf8"),
    code: readFileSync(resolve(result.generated, "application.mjs"), "utf8"),
  };
}

test("an app whose companions are not used builds the same entry and bundle as an app without them", async (t) => {
  const roku = {
    libraries: {
      "lib-a": {
        nativeModules: { Module: "./roku/Module.ts", Probed: null },
        setup: "./roku/setup.ts",
        files: { "build/NativeGradient": "./roku/Gradient.ts" },
        nativeFiles: false,
        appManifest: true,
      },
    },
  };
  const without = await project(t, {}, {});
  const unused = await project(t, companionPackage(roku), { "companion-x": "1" });
  assert.equal(without.entry, entryText("App", resolve(without.root, "App.tsx")));
  assert.equal(
    unused.entry.replace(unused.root, "<root>"),
    entryText("App", resolve(unused.root, "App.tsx")).replace(unused.root, "<root>"),
  );
  assert.equal(
    unused.code.split(unused.root).join("<root>"),
    without.code.split(without.root).join("<root>"),
  );
  assert.deepEqual(
    unused.result.warnings.filter((text) => !text.includes("supplies Roku support")),
    without.result.warnings,
  );
  assert.equal(
    unused.result.warnings.filter((text) => text.includes("supplies Roku support")).length,
    1,
  );
});

test("a build with libraries, a setup, a replaced file and an absent name registers them in order", async (t) => {
  const roku = {
    libraries: {
      "lib-gradient": {
        nativeModules: { Module: "./roku/Module.ts", EXDevLauncher: null },
        setup: "./roku/setup.ts",
        files: { "build/NativeGradient": "./roku/Gradient.ts" },
        appManifest: true,
      },
      "lib-not-installed": { nativeModules: { NeverUsed: "./roku/Module.ts" } },
    },
  };
  const { root, result, entry, code } = await project(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(roku, {
        peers: { "lib-gradient": "^3.0.0" },
        extra: {
          "node_modules/companion-x/roku/setup.ts":
            "export default (platform: { appManifest: { name?: string } | null }) => { console.log('companion-setup', platform.appManifest?.name); };\n",
        },
      }),
      "app.json": JSON.stringify({ expo: { name: "Demo", slug: "demo" } }),
      "App.tsx": useGradient,
    },
    installedGradient,
  );
  const base = resolve(root, "node_modules/companion-x/roku");
  assert.equal(
    entry,
    entryText("App", resolve(root, "App.tsx"), [
      'import { declareNativeModuleAbsent, registerNativeModule } from "react-native-roku/native";',
      `registerNativeModule("Module", (platform) => require(${JSON.stringify(`${base}/Module.ts`)}).default(platform));`,
      'declareNativeModuleAbsent("EXDevLauncher");',
      'import { provideAppManifest, runNativeSetup } from "react-native-roku/native";',
      `provideAppManifest(() => JSON.parse(${JSON.stringify(JSON.stringify({ name: "Demo", slug: "demo" }))}));`,
      `runNativeSetup("companion-x for lib-gradient", () => require(${JSON.stringify(`${base}/setup.ts`)}).default);`,
    ]),
  );
  // The setup file and the replacement are in the bundle; the library's own file is not.
  assert.match(code, /companion-setup/);
  assert.match(code, /companion-module/);
  assert.match(code, /companion-gradient/);
  assert.doesNotMatch(code, /library-web-gradient|library-native-gradient|NeverUsed/);
  assert.deepEqual(
    result.warnings.filter(
      (text) =>
        text.startsWith("Native ") || / of lib-gradient /.test(text) || /Android or iOS/.test(text),
    ),
    [
      "Native modules from installed libraries: EXDevLauncher (absent), Module (companion-x@0.1.0 for lib-gradient@3.1.0).",
      "1 file of lib-gradient comes from companion-x@0.1.0.",
    ],
  );
  assert.deepEqual(
    result.warnings.filter((text) => text.includes("lib-not-installed")),
    [],
  );
});

test("an app config is in the entry only when a declaration says appManifest: true", async (t) => {
  const section = { setup: "./roku/setup.ts" };
  const reads = {
    extra: { "node_modules/companion-x/roku/setup.ts": "export default (p) => p.appManifest;\n" },
  };
  const quiet = await project(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage({ libraries: { "lib-gradient": section } }, reads),
      "app.json": JSON.stringify({ expo: { name: "Demo" } }),
    },
    installedGradient,
  );
  assert.doesNotMatch(quiet.entry, /provideAppManifest|Demo/);
  assert.doesNotMatch(quiet.code, /Demo/);
  assert.match(quiet.entry, /runNativeSetup\("companion-x for lib-gradient"/);
  // Declared, in an app with no config: the entry provides null, so the read does not warn.
  const noConfig = await project(
    t,
    {
      ...gradientLibrary(),
      ...companionPackage(
        { libraries: { "lib-gradient": { ...section, appManifest: true } } },
        reads,
      ),
    },
    installedGradient,
  );
  assert.match(noConfig.entry, /provideAppManifest\(\(\) => null\);/);
});

// "keepAdapters" in roku.config.json: a library stays on the built-in adapter even when a
// companion for it is installed, so an app can move one library of a family at a time.

/** Two libraries with built-in adapters, served by one companion. */
function expoFamily(keepAdapters) {
  const library = (name) => ({
    [`node_modules/${name}/package.json`]: JSON.stringify({
      name,
      version: "58.0.0",
      main: "build/index.js",
    }),
    [`node_modules/${name}/build/index.js`]: `export default "real-${name}";\n`,
  });
  return {
    ...library("expo-secure-store"),
    ...library("expo-linear-gradient"),
    ...companionPackage({
      libraries: {
        "expo-secure-store": { nativeModules: { ExpoSecureStore: "./roku/Module.ts" } },
        "expo-linear-gradient": {
          nativeComponents: { ViewManagerAdapter_ExpoLinearGradient: "./roku/Gradient.ts" },
          files: { "build/index": "./roku/Gradient.ts" },
        },
      },
    }),
    ...(keepAdapters === undefined ? {} : { "roku.config.json": JSON.stringify({ keepAdapters }) }),
  };
}
const installedFamily = {
  "expo-secure-store": "1",
  "expo-linear-gradient": "1",
  "companion-x": "1",
};

test("migration: keepAdapters leaves a library on its adapter and applies the companion's other sections", (t) => {
  const all = read(app(t, expoFamily(), installedFamily));
  assert.deepEqual(all.kept, []);
  assert.ok(all.packages.has("expo-secure-store"));

  const root = app(t, expoFamily(["expo-secure-store"]), installedFamily);
  const result = read(root);
  assert.deepEqual(modulesOf(result), []);
  assert.deepEqual(
    result.components.map(({ name }) => name),
    ["ViewManagerAdapter_ExpoLinearGradient"],
  );
  assert.deepEqual(
    result.overlays.map(({ library }) => library),
    ["expo-linear-gradient"],
  );
  assert.deepEqual([...result.packages].sort(), ["companion-x", "expo-linear-gradient"]);
  assert.deepEqual(result.kept, [
    { library: "expo-secure-store", package: "companion-x", version: "0.1.0" },
  ]);
  assert.deepEqual(result.warnings, []);
  assert.equal(
    keptAdaptersMessage(result.kept),
    'Built-in adapters kept by roku.config.json "keepAdapters": expo-secure-store (not companion-x@0.1.0).',
  );
  assert.equal(keptAdaptersMessage([]), undefined);

  // Keeping every library the companion serves applies nothing of it.
  const both = read(
    app(t, expoFamily(["expo-secure-store", "expo-linear-gradient"]), installedFamily),
  );
  assert.equal(both.packages.size, 0);
  assert.deepEqual(both.components, []);
  assert.deepEqual(both.overlays, []);
  assert.deepEqual(
    both.kept.map(({ library }) => library),
    ["expo-linear-gradient", "expo-secure-store"],
  );
});

test("migration: keepAdapters for a package that declares Roku code for itself skips its declaration", (t) => {
  const root = app(
    t,
    {
      "node_modules/expo-secure-store/package.json": JSON.stringify({
        name: "expo-secure-store",
        version: "58.0.0",
        "react-native-roku": { nativeModules: { ExpoSecureStore: "./roku/Module.ts" } },
      }),
      "node_modules/expo-secure-store/roku/Module.ts": "export default () => ({});\n",
      "roku.config.json": JSON.stringify({ keepAdapters: ["expo-secure-store"] }),
    },
    { "expo-secure-store": "1" },
  );
  const result = read(root);
  assert.deepEqual(result.modules, []);
  assert.equal(result.packages.size, 0);
  assert.deepEqual(result.kept, [
    { library: "expo-secure-store", package: "expo-secure-store", version: "58.0.0" },
  ]);
});

test("migration: keepAdapters warns when it changes nothing, and when a kept library's setup does not run", (t) => {
  const unused = read(app(t, expoFamily(["expo-secure-store", "expo-font"]), installedFamily));
  assert.deepEqual(unused.warnings, [
    'roku.config.json keeps expo-font on its built-in adapter ("keepAdapters"), but no installed package declares Roku code for it. The legacy adapter will handle its imports.',
  ]);

  const withSetup = app(
    t,
    {
      ...gradientLibrary("expo-modules-core"),
      ...gradientLibrary("expo-crypto"),
      ...companionPackage({
        libraries: {
          "expo-modules-core": { setup: "./roku/setup.ts" },
          "expo-crypto": { nativeModules: { ExpoCrypto: "./roku/Module.ts" } },
        },
      }),
      "roku.config.json": JSON.stringify({ keepAdapters: ["expo-modules-core"] }),
    },
    { "expo-modules-core": "1", "expo-crypto": "1", "companion-x": "1" },
  );
  const result = read(withSetup);
  assert.deepEqual(result.setups, []);
  assert.deepEqual(
    modulesOf(result).map(({ name }) => name),
    ["ExpoCrypto"],
  );
  assert.deepEqual(result.warnings, [
    'expo-modules-core stays on its built-in adapter (roku.config.json "keepAdapters"), so the setup that companion-x@0.1.0 supplies for it does not run. Its other libraries that rely on that setup may not work.',
  ]);
});

test("migration: keepAdapters must list package names that have a built-in adapter", async (t) => {
  const { readRokuConfig, rokuConfigKeys } = await import("./project.mjs");
  assert.ok(rokuConfigKeys.includes("keepAdapters"));
  assert.deepEqual([...readKeptAdapters(undefined)], []);
  assert.deepEqual([...readKeptAdapters(["expo-secure-store"])], ["expo-secure-store"]);
  for (const [value, pattern] of [
    ["expo-secure-store", /"keepAdapters" must be a list of library names/],
    [[""], /"keepAdapters" must be a list of library names/],
    [[3], /"keepAdapters" must be a list of library names/],
    [["lib-gradient"], /names "lib-gradient", which has no built-in adapter/],
    [["expo-router/stack"], /names "expo-router\/stack", which has no built-in adapter/],
  ]) {
    assert.throws(() => readKeptAdapters(value), pattern);
    const root = app(
      t,
      {
        ...expoFamily(),
        "roku.config.json": JSON.stringify({ name: "Demo", keepAdapters: value }),
        "src/App.tsx": "export default function App() { return null; }\n",
      },
      installedFamily,
    );
    assert.throws(() => read(root), pattern);
    assert.throws(() => readRokuConfig(root), pattern);
  }
});

/** Bundles like `bundle`, with react-native-roku's own sources read as one marker line each. */
async function bundleMarkingAdapters(root, source) {
  const runtime = resolve(dirname(require.resolve("react-native-roku/package.json")), "src");
  const result = await build({
    stdin: { contents: source, resolveDir: root, loader: "ts" },
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: "esm",
    logLevel: "silent",
    define: { __DEV__: "false" },
    plugins: [
      {
        name: "mark-adapters",
        setup(builder) {
          builder.onLoad({ filter: /.*/ }, (args) =>
            args.path.startsWith(runtime + "/")
              ? {
                  contents: `export default ${JSON.stringify(`adapter:${args.path.slice(runtime.length + 1)}`)};\n`,
                  loader: "js",
                }
              : undefined,
          );
        },
      },
      rokuPlugin({ root, generatedDirectory: resolve(root, ".generated") }),
    ],
  });
  return result.outputFiles[0].text;
}
const useFamily = `import store from "expo-secure-store"; import * as gradient from "expo-linear-gradient"; console.log(store, gradient);`;

test("migration: esbuild bundles the adapter for a kept library and the companion for the others", async (t) => {
  const all = await bundleMarkingAdapters(app(t, expoFamily(), installedFamily), useFamily);
  assert.match(all, /real-expo-secure-store/);
  assert.match(all, /companion-gradient/);
  assert.doesNotMatch(all, /adapter:/);

  const kept = await bundleMarkingAdapters(
    app(t, expoFamily(["expo-secure-store"]), installedFamily),
    useFamily,
  );
  assert.match(kept, /adapter:services\/secureStore\.ts/);
  assert.doesNotMatch(kept, /real-expo-secure-store/);
  assert.match(kept, /companion-gradient/);
  assert.doesNotMatch(kept, /adapter:react-native\/linearGradient/);
});

test("migration: Metro resolves the adapter for a kept library and the companion for the others", (t) => {
  const resolveIn = (root, name) =>
    withRoku({ projectRoot: root, resolver: {} }, { root }).resolver.resolveRequest(
      {
        originModulePath: resolve(root, "App.tsx"),
        resolveRequest: (_context, request) => ({
          type: "sourceFile",
          filePath: resolve(root, "node_modules", request, "build/index.js"),
        }),
      },
      name,
      "roku",
    ).filePath;
  const adapter = require("./index.mjs").resolveRuntime("secure-store");
  const all = app(t, expoFamily(), installedFamily);
  assert.equal(
    resolveIn(all, "expo-secure-store"),
    resolve(all, "node_modules/expo-secure-store/build/index.js"),
  );
  const root = app(t, expoFamily(["expo-secure-store"]), installedFamily);
  assert.equal(resolveIn(root, "expo-secure-store"), adapter);
  assert.equal(
    resolveIn(root, "expo-linear-gradient"),
    resolve(root, "node_modules/companion-x/roku/Gradient.ts"),
  );
});

test("nested setup, manifest reads and cross-package changes require explicit approval", (t) => {
  for (const spec of [
    { setup: "./roku/setup.ts" },
    { appManifest: true, nativeModules: { X: "./roku/Module.ts" } },
    { for: "lib-gradient", files: { "build/NativeGradient": "./roku/Gradient.ts" } },
  ]) {
    const root = app(
      t,
      {
        ...gradientLibrary(),
        ...companionPackage(spec),
        "node_modules/parent/package.json": JSON.stringify({
          name: "parent",
          dependencies: { "companion-x": "*" },
        }),
        "roku.config.json": JSON.stringify({ trustedLibraries: ["companion-x@0.0.9"] }),
      },
      { parent: "1" },
    );
    assert.throws(() => read(root), /Unapproved Roku library access.*companion-x@0.1.0/);
    for (const rule of [
      "companion-x",
      "companion-x@0.1.0",
      "companion-x@~0.1.0",
      "companion-x@>=0.1.0 <1",
    ]) {
      writeFileSync(
        resolve(root, "roku.config.json"),
        JSON.stringify({ trustedLibraries: [rule] }),
      );
      assert.equal(read(root).access.length, 1);
    }
    const direct = app(t, { ...gradientLibrary(), ...companionPackage(spec) }, installedGradient);
    assert.deepEqual(read(direct).access, read(root).access);
    const [entry] = read(root).access;
    assert.equal(entry.provider, "companion-x@0.1.0");
    assert.equal(entry.appManifest, !!spec.appManifest);
    assert.equal(entry.setup, spec.setup ?? null);
    assert.deepEqual(entry.files, Object.entries(spec.files ?? {}));
  }
});

test("direct companion entries belong to the target without extra approval", (t) => {
  const spec = { entry: "./roku/Gradient.ts", subpaths: { "ui/icon": "./roku/Module.ts" } };
  const files = {
    ...gradientLibrary(),
    ...companionPackage({ libraries: { "lib-gradient": spec } }),
  };
  const create = (extra = {}) => app(t, { ...files, ...extra }, installedGradient);
  const root = create();
  const result = read(root);
  assert.equal(
    result.entries.get("lib-gradient"),
    resolve(root, "node_modules/companion-x/roku/Gradient.ts"),
  );
  assert.equal(
    result.entries.get("lib-gradient/ui/icon"),
    resolve(root, "node_modules/companion-x/roku/Module.ts"),
  );
  assert.equal(result.entries.has("companion-x"), false);
  assert.equal(result.access[0].provider, "companion-x@0.1.0");
  assert.equal(result.access[0].entry, spec.entry);
  assert.deepEqual(result.access[0].subpaths, Object.entries(spec.subpaths));
  assert.throws(
    () =>
      read(
        create({
          "node_modules/lib-gradient/package.json": JSON.stringify({
            name: "lib-gradient",
            "react-native-roku": { entry: "./build/index.js" },
          }),
        }),
      ),
    /Multiple providers for Roku import lib-gradient/,
  );
  const unused = app(t, companionPackage({ for: "lib-gradient", ...spec }), { "companion-x": "1" });
  assert.equal(read(unused).entries.size, 0);
});

test("direct companion subpaths stay inside the provider", (t) => {
  const create = (subpaths, config = {}) =>
    app(
      t,
      {
        ...gradientLibrary(),
        ...companionPackage({ for: "lib-gradient", subpaths }),
        "roku.config.json": JSON.stringify(config),
      },
      installedGradient,
    );
  assert.equal(
    read(create({ icon: "./roku/Module.ts" }, { trustedLibraries: [] })).entries.size,
    1,
  );
  for (const rule of ["companion-x@", "companion-x@ || 1", "companion-x@invalid", true])
    assert.throws(
      () => read(create({ icon: "./roku/Module.ts" }, { trustedLibraries: [rule] })),
      /package@range/,
    );
  assert.throws(() => read(create({ "package.json": "./roku/Module.ts" })), /Invalid Roku subpath/);
  assert.throws(
    () => read(create({ icon: "./../lib-gradient/build/index.js" })),
    /inside the package/,
  );
  const core = app(
    t,
    {
      ...gradientLibrary("react-native"),
      ...companionPackage({ for: "react-native", entry: "./roku/Module.ts" }),
    },
    { "companion-x": "1" },
  );
  assert.throws(() => read(core), /cannot replace react-native/);
});

test("optional dependencies are discovered but need approval for setup", (t) => {
  const name = "@scope/provider";
  const root = app(t, {
    "package.json": JSON.stringify({ optionalDependencies: { [name]: "*" } }),
    ...companionPackage({ setup: "./roku/setup.ts" }, { name }),
  });
  assert.throws(() => read(root), /Unapproved Roku library access/);
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ trustedLibraries: [name + "@~0.1.0"] }),
  );
  assert.equal(read(root).setups[0].package, name);
});
