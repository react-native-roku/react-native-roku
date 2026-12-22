import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { rokuPlugin } from "./esbuild.mjs";
import { firebaseNativeModuleWeb, prepareFirebaseNativeModules } from "../legacy/firebase.mjs";

/** The shape of `@react-native-firebase/app@27.2.0` `dist/module/internal/nativeModuleWeb.js`. */
const upstream = `"use strict";

import RNFBAppModule from "./web/RNFBAppModule.js";
import { APP_NATIVE_MODULE } from "./constants.js";
import { createNativeModuleDebugProxy } from "./nativeModuleDebug.js";

// Register before exporting getters — RNFBNativeEventEmitter instantiates during circular imports.
const nativeModuleRegistry = {
  RNFBAppModule: RNFBAppModule,
  [APP_NATIVE_MODULE]: RNFBAppModule
};
const memoizedDebugProxies = new Map();
export function getReactNativeModule(moduleName) {
  const nativeModule = nativeModuleRegistry[moduleName];
  if (!nativeModule) {
    throw new Error(\`Native module \${moduleName} is not registered.\`);
  }
  return nativeModule;
}
export function setReactNativeModule(moduleName, nativeModule) {
  nativeModuleRegistry[moduleName] = nativeModule;
  memoizedDebugProxies.delete(moduleName);
}
`;

async function load(development, initialize = undefined) {
  const directory = mkdtempSync(join(tmpdir(), "rnr-firebase-"));
  try {
    mkdirSync(join(directory, "web"));
    const fixture =
      initialize ??
      "async function (options, appConfig) { this.calls?.push(appConfig.name); return { options, appConfig }; }";
    writeFileSync(
      join(directory, "web/RNFBAppModule.js"),
      `export default { NATIVE_FIREBASE_APPS: [], FIREBASE_RAW_JSON: "{}", calls: [], initializeApp: ${fixture} };`,
    );
    writeFileSync(
      join(directory, "constants.js"),
      `export const APP_NATIVE_MODULE = "NativeRNFBTurboApp";`,
    );
    writeFileSync(
      join(directory, "nativeModuleDebug.js"),
      "export const createNativeModuleDebugProxy = () => ({});",
    );
    writeFileSync(
      join(directory, "nativeModuleWeb.js"),
      `globalThis.__DEV__ = ${development};\n${prepareFirebaseNativeModules(upstream)}`,
    );
    return await import(pathToFileURL(join(directory, "nativeModuleWeb.js")).href);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("only the pinned web native module registry is corrected", () => {
  const path =
    "/app/node_modules/@react-native-firebase/app/dist/module/internal/nativeModuleWeb.js";
  assert.ok(firebaseNativeModuleWeb.test(path));
  assert.ok(firebaseNativeModuleWeb.test(path.replaceAll("/", "\\")));
  assert.ok(!firebaseNativeModuleWeb.test(path.replace("nativeModuleWeb", "nativeModule")));
  assert.ok(!firebaseNativeModuleWeb.test(path.replace("app/dist", "auth/dist")));
  const warnings = [];
  const drifted = upstream.replace("RNFBAppModule: RNFBAppModule,", "");
  assert.equal(
    prepareFirebaseNativeModules(drifted, (message) => warnings.push(message)),
    drifted,
  );
  const renamed = upstream.replace("setReactNativeModule", "other");
  assert.equal(
    prepareFirebaseNativeModules(renamed, (message) => warnings.push(message)),
    renamed,
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Review the pinned React Native Firebase/);
});

test("getApp finds an empty default app, warns once in development, and crashlytics records nothing", async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const web = await load(true);
    const app = web.getReactNativeModule("NativeRNFBTurboApp");
    assert.equal(app, web.getReactNativeModule("RNFBAppModule"));
    assert.equal(warnings.length, 0, "nothing is said until the apps are read");
    assert.deepEqual(app.NATIVE_FIREBASE_APPS, [
      {
        appConfig: {
          name: "[DEFAULT]",
          automaticResourceManagement: false,
          automaticDataCollectionEnabled: false,
        },
        options: {},
      },
    ]);
    assert.deepEqual(
      Object.keys(app.NATIVE_FIREBASE_APPS[0].options),
      [],
      "the options are empty, no key or id is made up",
    );
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0][0], "RNR_FIREBASE_UNAVAILABLE");
    assert.match(warnings[0][1], /not available on Roku/);
    void app.NATIVE_FIREBASE_APPS;
    assert.equal(warnings.length, 1, "one warning");
    const crash = web.getReactNativeModule("NativeRNFBTurboCrashlytics");
    assert.equal(crash.isCrashlyticsCollectionEnabled, false);
    assert.equal(crash.log("x"), undefined);
    assert.equal(await crash.didCrashOnPreviousExecution(), false);
    assert.equal(await crash.checkForUnsentReports(), false);
    assert.equal(await crash.recordErrorPromise({}), undefined);
    assert.throws(() => web.getReactNativeModule("NativeRNFBTurboAuth"), /not registered/);
    // Auth is not given a stand-in: its own module registers itself with the library's web SDK.
    web.setReactNativeModule("NativeRNFBTurboAuth", {
      signInAnonymously: () => Promise.reject(Error("no app")),
    });
    await assert.rejects(
      web.getReactNativeModule("NativeRNFBTurboAuth").signInAnonymously(),
      /no app/,
    );
  } finally {
    console.warn = warn;
  }
});

test("an app that initializes [DEFAULT] itself keeps the library's behavior; production is silent", async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const web = await load(false);
    const app = web.getReactNativeModule("NativeRNFBTurboApp");
    await app.initializeApp({ apiKey: "k" }, { name: "[DEFAULT]" });
    assert.deepEqual(app.NATIVE_FIREBASE_APPS, []);
    assert.equal(warnings.length, 0);
    const other = await load(false);
    assert.equal(other.getReactNativeModule("NativeRNFBTurboApp").NATIVE_FIREBASE_APPS.length, 1);
    assert.equal(warnings.length, 0, "production builds are silent");
    await other.getReactNativeModule("NativeRNFBTurboApp").initializeApp({}, { name: "second" });
    assert.equal(other.getReactNativeModule("NativeRNFBTurboApp").NATIVE_FIREBASE_APPS.length, 1);
  } finally {
    console.warn = warn;
  }
});

test("a failed configured default app leaves optional Firebase diagnostics available", async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const web = await load(
      true,
      `async function (options, appConfig) {
      await Promise.resolve();
      if (!options.apiKey) throw Error("configuration unavailable");
      return { options, appConfig };
    }`,
    );
    const app = web.getReactNativeModule("NativeRNFBTurboApp");
    const failed = app.initializeApp({}, { name: "[DEFAULT]" });
    assert.deepEqual(app.NATIVE_FIREBASE_APPS, []);
    await assert.rejects(failed, /configuration unavailable/);
    assert.equal(app.NATIVE_FIREBASE_APPS.length, 1);
    assert.equal(app.NATIVE_FIREBASE_APPS.length, 1);
    assert.equal(warnings.filter((args) => args[0] === "RNR_FIREBASE_UNAVAILABLE").length, 1);
    await app.initializeApp({ apiKey: "fixture" }, { name: "[DEFAULT]" });
    assert.deepEqual(app.NATIVE_FIREBASE_APPS, []);
    await assert.rejects(app.initializeApp({}, { name: "[DEFAULT]" }), /configuration unavailable/);
    assert.deepEqual(app.NATIVE_FIREBASE_APPS, []);
  } finally {
    console.warn = warn;
  }
});

test("migration: the Roku frontend build corrects only the pinned Firebase file", async () => {
  const root = mkdtempSync(join(tmpdir(), "roku-firebase-build-"));
  writeFileSync(join(root, "roku.config.json"), '{"legacyAdapters":true}');
  const write = (path, contents) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), contents);
  };
  try {
    write("package.json", '{"name":"consumer","type":"module"}');
    const internal = "node_modules/@react-native-firebase/app/dist/module/internal";
    write(
      "node_modules/@react-native-firebase/app/package.json",
      '{"name":"@react-native-firebase/app","version":"27.2.0","type":"module"}',
    );
    write(`${internal}/nativeModuleWeb.js`, upstream);
    write(`${internal}/web/RNFBAppModule.js`, "export default { NATIVE_FIREBASE_APPS: [] };");
    write(`${internal}/constants.js`, 'export const APP_NATIVE_MODULE = "NativeRNFBTurboApp";');
    write(
      `${internal}/nativeModuleDebug.js`,
      "export const createNativeModuleDebugProxy = () => ({});",
    );
    write(
      `${internal}/nativeModule.js`,
      'export { getReactNativeModule } from "./nativeModuleWeb.js";',
    );
    const result = await build({
      stdin: {
        contents:
          'export { getReactNativeModule } from "@react-native-firebase/app/dist/module/internal/nativeModule.js";',
        resolveDir: root,
      },
      bundle: true,
      write: false,
      format: "esm",
      define: { __DEV__: "true" },
      plugins: [rokuPlugin({ root })],
      logLevel: "silent",
    });
    const text = result.outputFiles[0].text;
    assert.match(text, /RNR_FIREBASE_UNAVAILABLE/);
    assert.match(text, /NativeRNFBTurboCrashlytics/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
