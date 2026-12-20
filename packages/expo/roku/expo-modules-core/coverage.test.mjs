// Run with: node --test roku/*/*.test.mjs  (Node 24 or newer), from a folder that has
// the Expo libraries installed, or with EXPO_MODULES_CORE_DIR (and the like) naming each.
// Fails when the real library has a name that coverage.ts does not classify.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClassified,
  files,
  library,
  membersRead,
  printCounts,
} from "../shared/testSupport.mjs";
import { classMembers, count, eventEmitter, globals, probedModules } from "./coverage.ts";
import { ABSENT_MODULES } from "./modules.ts";
import { EXPO_MODULES_CORE_VERSION } from "./install.ts";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

const core = library("expo-modules-core");

/** The class body that starts at `start` in a declaration file: its method and property names. */
function classMemberNames(source, start) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `cannot find "${start}"`);
  const rest = source.slice(from + start.length);
  const end = rest.search(/^}/m);
  return new Set(
    [...rest.slice(0, end).matchAll(/^\s{4}(?:readonly )?([A-Za-z_]\w*)\??[(<:]/gm)]
      .map((match) => match[1])
      .filter((name) => !/^_.*DONT_USE_IT$/.test(name) && name !== "constructor"),
  );
}

test("the library is the SDK 58 release this was written for", () => {
  assert.match(core.version, /^58\./);
  const [major, minor] = EXPO_MODULES_CORE_VERSION.split(".");
  assert.equal(core.version.split(".").slice(0, 2).join("."), `${major}.${minor}`);
});

test("every member of globalThis.expo is classified", () => {
  const source = core.read("build/ts-declarations/global.d.ts");
  const body = source.slice(
    source.indexOf("declare namespace ExpoGlobal"),
    source.indexOf("declare global"),
  );
  const names = new Set(
    [...body.matchAll(/export (?:let|const|function) ([A-Za-z_]\w*)/g)].map((match) => match[1]),
  );
  for (const match of body.matchAll(/export \{ ([A-Za-z_]\w*) \}/g)) names.add(match[1]);
  assert.ok(names.size >= 13, `only ${names.size} globals found: the parser needs a look`);
  // Read by the library's JavaScript, declared nowhere.
  const read = new Set();
  for (const file of files(core.folder, "build", /\.js$/)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/expo\??\.\[?['"]?(__expo_app_identifier__)/g))
      read.add(match[1]);
  }
  for (const name of read) names.add(name);
  checkClassified("global", names, globals);
});

test("every member of the emitter and module classes is classified", () => {
  const emitter = classMemberNames(
    core.read("build/ts-declarations/EventEmitter.d.ts"),
    "export declare class EventEmitter",
  );
  assert.ok(emitter.has("addListener") && emitter.has("emit"), "parser guard");
  checkClassified("EventEmitter member", emitter, eventEmitter);
  const names = new Set([
    ...classMemberNames(
      core.read("build/ts-declarations/NativeModule.d.ts"),
      "export declare class NativeModule",
    ),
    ...classMemberNames(
      core.read("build/ts-declarations/SharedObject.d.ts"),
      "export declare class SharedObject",
    ),
    ...classMemberNames(
      core.read("build/ts-declarations/SharedRef.d.ts"),
      "export declare class SharedRef",
    ),
  ]);
  // Read by LegacyEventEmitter.js to tell a new module from an old one.
  if (core.read("build/LegacyEventEmitter.js").includes("__expo_module_name__"))
    names.add("__expo_module_name__");
  assert.ok(names.has("ViewPrototypes") && names.has("release") && names.has("nativeRefType"));
  checkClassified("class member", names, classMembers);
});

test("every module an Expo library probes by its absence is classified, and reads as absent", () => {
  assert.deepEqual([...ABSENT_MODULES].sort(), Object.keys(probedModules).sort());
});

test("every requireOptionalNativeModule name in the installed Expo libraries is supplied, absent, or known", () => {
  // Names this package registers.
  const supplied = new Set([
    "ExponentConstants",
    "ExpoSplashScreen",
    "ExpoLinking",
    "ExpoAsset",
    "ExpoFontLoader",
    "ExpoSecureStore",
    "ExpoWebBrowser",
  ]);
  // Libraries this package does not serve: their optional module becomes a stand-in
  // that warns once (modules.ts), and the library's own code handles what it answers.
  const notServed = new Set(["ExpoImage", "ExponentFileSystem"]);
  const found = new Set();
  const installed = readdirSync(dirname(core.folder)).filter((name) => /^expo(-|$)/.test(name));
  assert.ok(installed.length > 5, "the scan found the installed Expo libraries");
  for (const name of installed) {
    for (const file of files(join(dirname(core.folder), name), "build", /\.js$/)) {
      if (/\.web\.js$/.test(file)) continue;
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(
        /requireOptionalNativeModule(?:<[^>(]*>)?\(\s*['"]([A-Za-z0-9_]+)['"]/g,
      ))
        found.add(match[1]);
      // try { requireNativeModule('X') } catch is also a probe.
      for (const match of text.matchAll(
        /try\s*\{\s*return requireNativeModule\(['"]([A-Za-z0-9_]+)['"]\)/g,
      ))
        found.add(match[1]);
    }
  }
  assert.ok(found.has("ExpoUpdates") && found.has("ExpoGo"), "the scan found the known probes");
  const unknown = [...found].filter(
    (name) => !supplied.has(name) && !notServed.has(name) && !ABSENT_MODULES.includes(name),
  );
  assert.deepEqual(
    unknown,
    [],
    `new optional module names; classify them in modules.ts: ${unknown.join(", ")}`,
  );
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-modules-core ${core.version} on Roku`,
    {
      "globalThis.expo": globals,
      EventEmitter: eventEmitter,
      "class members": classMembers,
      "absent by design": probedModules,
    },
    count,
  );
});
