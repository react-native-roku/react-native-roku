import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClassified,
  library,
  membersRead,
  nativeMembers,
  printCounts,
} from "../shared/testSupport.mjs";
import { ABSENT_MODULES } from "../expo-modules-core/modules.ts";
import { count, module as moduleTable, reactNative } from "./coverage.ts";

const bar = library("expo-status-bar");

test("every ExpoStatusBar member, native or read by the library, is classified", () => {
  const names = new Set(nativeMembers(bar.folder, "ExpoStatusBar").keys());
  assert.ok(names.has("getVerticalBarEdge"), "parser guard");
  for (const name of membersRead(bar.read("build/NativeStatusBarWrapper.js"), "ExpoStatusBar"))
    names.add(name);
  checkClassified("ExpoStatusBar member", names, moduleTable);
});

test("the module is read as optional and is absent here", () => {
  assert.match(
    bar.read("build/ExpoStatusBar.js"),
    /requireOptionalNativeModule\('ExpoStatusBar'\)/,
  );
  assert.ok(ABSENT_MODULES.includes("ExpoStatusBar"));
});

test("the react-native calls the library makes are classified", () => {
  const source = bar.read("build/NativeStatusBarWrapper.js");
  assert.match(
    source,
    /import \{ Appearance, StatusBar as NativeStatusBar, useColorScheme \} from 'react-native'/,
  );
  checkClassified(
    "react-native name",
    new Set(["StatusBar", "Appearance", "useColorScheme"]),
    reactNative,
  );
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-status-bar ${bar.version} on Roku`,
    { ExpoStatusBar: moduleTable, "react-native": reactNative },
    count,
  );
});
