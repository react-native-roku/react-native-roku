import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClassified,
  library,
  membersRead,
  nativeMembers,
  printCounts,
} from "../shared/testSupport.mjs";
import { count, module as moduleTable, modules } from "./coverage.ts";
import createExpoSplashScreen from "./ExpoSplashScreen.ts";

const splash = library("expo-splash-screen");

test("every ExpoSplashScreen member, native or read by the library, is classified", () => {
  const names = new Set(nativeMembers(splash.folder, "ExpoSplashScreen").keys());
  assert.ok(names.has("preventAutoHideAsync") && names.has("hide"), "parser guard");
  for (const name of membersRead(splash.read("build/SplashScreen.native.js"), "SplashModule"))
    names.add(name);
  checkClassified("ExpoSplashScreen member", names, moduleTable);
});

test("the modules the library asks for are classified", () => {
  const source = splash.read("build/SplashScreen.native.js");
  const names = new Set(
    [...source.matchAll(/requireOptionalNativeModule\('(\w+)'\)/g)].map((m) => m[1]),
  );
  names.add("ExpoGo"); // through isRunningInExpoGo()
  checkClassified("module", names, modules);
});

function platform() {
  const calls = [];
  return {
    calls,
    launch: { hold: () => calls.push("hold"), release: () => calls.push("release") },
  };
}

test("preventAutoHideAsync holds the launch signal once, and hide lets it go once", async () => {
  const roku = platform();
  const module = createExpoSplashScreen(roku);
  assert.equal(await module.preventAutoHideAsync(), true);
  assert.equal(await module.preventAutoHideAsync(), true);
  assert.deepEqual(roku.calls, ["hold"]);
  module.hide();
  await module.hideAsync();
  assert.deepEqual(roku.calls, ["hold", "release"]);
  // Holding again after the release is a new hold.
  await module.preventAutoHideAsync();
  assert.deepEqual(roku.calls, ["hold", "release", "hold"]);
});

test("hide without a hold does nothing, and setOptions is accepted", () => {
  const roku = platform();
  const module = createExpoSplashScreen(roku);
  module.hide();
  module.setOptions({ fade: true, duration: 100 });
  assert.deepEqual(roku.calls, []);
});

test("expo-router's internal calls hold, and release unless the app took control", async () => {
  const router = platform();
  const module = createExpoSplashScreen(router);
  await module.internalPreventAutoHideAsync();
  await module.internalMaybeHideAsync();
  assert.deepEqual(router.calls, ["hold", "release"]);
  const app = platform();
  const controlled = createExpoSplashScreen(app);
  await controlled.preventAutoHideAsync();
  await controlled.internalPreventAutoHideAsync();
  await controlled.internalMaybeHideAsync();
  assert.deepEqual(app.calls, ["hold"], "the app decides when to hide");
  controlled.hide();
  assert.deepEqual(app.calls, ["hold", "release"]);
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-splash-screen ${splash.version} on Roku`,
    { ExpoSplashScreen: moduleTable, modules },
    count,
  );
});
