import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClassified,
  library,
  membersRead,
  nativeMembers,
  printCounts,
  typeMembers,
} from "../shared/testSupport.mjs";
import { count, members, modules } from "./coverage.ts";
import createExponentConstants from "./ExponentConstants.ts";

const constants = library("expo-constants");

test("every member of Constants is classified", () => {
  const types = constants.read("build/Constants.types.d.ts");
  const names = new Set([
    ...typeMembers(types, "export type NativeConstants = {"),
    ...typeMembers(types, "export type Constants = NativeConstants & {"),
  ]);
  assert.ok(
    names.size >= 24 && names.has("sessionId") && names.has("getWebViewUserAgentAsync"),
    "parser guard",
  );
  checkClassified("Constants member", names, members);
});

test("every member the native module defines is a Constants member", () => {
  const defined = nativeMembers(constants.folder, "ExponentConstants");
  assert.ok(defined.has("getWebViewUserAgentAsync"), "parser guard");
  // The constants themselves come from the services' dictionaries.
  const keys = new Set(defined.keys());
  const objc = constants.read("ios/EXConstantsObjC/EXConstantsService.m");
  for (const match of objc.matchAll(/@"(\w+)":/g)) keys.add(match[1]);
  const kotlin = constants.read("android/src/main/java/expo/modules/constants/ConstantsService.kt");
  for (const match of kotlin.matchAll(/"(\w+)" to /g)) keys.add(match[1]);
  assert.ok(keys.has("sessionId") && keys.has("systemVersion"), "parser guard");
  // `platform` holds { ios: { buildNumber } } and { android: {} }: those are its contents.
  for (const inner of ["ios", "android", "buildNumber"]) keys.delete(inner);
  const missing = [...keys].filter((key) => !Object.hasOwn(members, key));
  assert.deepEqual(missing, [], `native constants not classified: ${missing.join(", ")}`);
});

test("the module names the library reads are classified", () => {
  const source =
    constants.read("build/Constants.js") + constants.read("build/ExponentConstants.js");
  const names = new Set();
  for (const match of source.matchAll(/requireOptionalNativeModule\('(\w+)'\)/g))
    names.add(match[1]);
  for (const match of source.matchAll(/NativeModules\.(\w+)/g)) names.add(match[1]);
  assert.deepEqual([...names].sort(), ["EXDevLauncher", "ExpoUpdates", "ExponentConstants"]);
  checkClassified("module", names, modules);
});

test("the module carries the members the iOS and Android module has, and the app's manifest", () => {
  const manifest = { name: "Journey", slug: "journey", scheme: "journey", version: "1.2.3" };
  const module = createExponentConstants({ appManifest: manifest });
  assert.equal(module.manifest, manifest);
  assert.equal(module.executionEnvironment, "bare");
  assert.match(
    module.sessionId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  for (const key of [
    "statusBarHeight",
    "deviceName",
    "systemFonts",
    "debugMode",
    "isHeadless",
    "platform",
  ])
    assert.ok(key in module, key);
  assert.equal(module.isHeadless, false);
  assert.equal(module.debugMode, false, "no __DEV__ outside a build");
  assert.equal(createExponentConstants({ appManifest: null }).manifest, null);
  // Every key it has is a Constants member the library knows.
  const unknown = Object.keys(module).filter((key) => !Object.hasOwn(members, key));
  assert.deepEqual(unknown, []);
  return module.getWebViewUserAgentAsync().then((agent) => assert.equal(agent, null));
});

test("each launch has its own session id", () => {
  const a = createExponentConstants({ appManifest: null }).sessionId;
  const b = createExponentConstants({ appManifest: null }).sessionId;
  assert.notEqual(a, b);
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-constants ${constants.version} on Roku`,
    { "Constants members": members, "native modules": modules },
    count,
  );
});
