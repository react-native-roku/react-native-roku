import assert from "node:assert/strict";
import { test } from "node:test";
import { checkClassified, library, printCounts } from "../shared/testSupport.mjs";
import { count, exports as exportTable, startup } from "./coverage.ts";

const expo = library("expo");

test("every runtime export of expo is classified", () => {
  const source = expo.read("build/Expo.js").replace(/\/\/[^\n]*/g, "");
  const names = new Set();
  for (const match of source.matchAll(/export \{([^}]*)\} from/g))
    for (const part of match[1].split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop();
      if (name) names.add(name.replace(/^default as /, ""));
    }
  assert.ok(
    names.has("registerRootComponent") && names.has("useEvent") && names.size >= 25,
    `only ${names.size} exports: parser guard`,
  );
  checkClassified("export", names, exportTable);
});

test("everything Expo.fx.js does at startup is classified", () => {
  const source = expo.read("build/Expo.fx.js");
  const names = new Set([...source.matchAll(/^import '([^']+)'/gm)].map((m) => m[1]));
  for (const match of source.matchAll(/require\('([^']+)'\)/g)) names.add(match[1]);
  assert.ok(names.has("expo-asset") && names.has("./winter"), "parser guard");
  // Not an import: what the file reads and registers.
  assert.ok(
    source.includes("requireNativeModule") === false,
    "ExpoGo is read through environment/ExpoGo",
  );
  assert.ok(expo.read("build/environment/ExpoGo.js").includes("requireNativeModule('ExpoGo')"));
  names.add("ExpoGo");
  assert.ok(source.includes("NativeModules.EXDevLauncher"));
  names.add("EXDevLauncher");
  assert.ok(source.includes("AppRegistry.registerComponent('main', ()=>AppEntryNotFound)"));
  names.add("AppRegistry.registerComponent('main', AppEntryNotFound)");
  // './async-require/messageSocket' is a require() in a development-only branch.
  checkClassified("startup step", names, startup);
});

test("the file this package replaces is the one that fails without a window", () => {
  const socket = expo.read("build/async-require/messageSocket.js");
  assert.match(socket, /window\.location\.protocol/);
  assert.match(expo.read("build/Expo.fx.js"), /require\('\.\/async-require\/messageSocket'\)/);
  // The plain winter runtime is the one that installs nothing; the native one replaces fetch.
  assert.ok(expo.exists("build/winter/runtime.native.js"));
  assert.match(expo.read("build/winter/runtime.native.js"), /install\('fetch'/);
  assert.doesNotMatch(expo.read("build/winter/runtime.js"), /install\('fetch'/);
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo ${expo.version} on Roku`,
    { exports: exportTable, "startup steps": startup },
    count,
  );
});
