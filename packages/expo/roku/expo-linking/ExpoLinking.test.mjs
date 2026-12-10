import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClassified,
  library,
  membersRead,
  nativeMembers,
  printCounts,
} from "../shared/testSupport.mjs";
import { NativeModule } from "../expo-modules-core/classes.ts";
import { count, module as moduleTable, modules, reactNativeLinking } from "./coverage.ts";
import createExpoLinking from "./ExpoLinking.ts";

const linking = library("expo-linking");

test("every ExpoLinking member, native or read by the library, is classified", () => {
  const names = new Set(nativeMembers(linking.folder, "ExpoLinking").keys());
  assert.ok(names.has("getLinkingURL") && names.has("onURLReceived"), "parser guard");
  for (const name of membersRead(linking.read("build/Linking.js"), "ExpoLinking")) names.add(name);
  checkClassified("ExpoLinking member", names, moduleTable);
});

test("every call on react-native's Linking is classified", () => {
  const names = membersRead(linking.read("build/Linking.js"), "RNLinking");
  assert.ok(names.size >= 5, "parser guard");
  checkClassified("Linking call", names, reactNativeLinking);
});

test("the modules the library asks for are classified", () => {
  const names = new Set();
  for (const file of ["ExpoLinking.js", "createURL.js", "Schemes.js"])
    for (const match of linking.read(`build/${file}`).matchAll(/requireNativeModule\('(\w+)'\)/g))
      names.add(match[1]);
  names.add("ExponentConstants"); // through expo-constants
  checkClassified("module", names, modules);
});

/** A platform whose current link and subscribers the test controls. */
function platform(initial = null) {
  const state = { url: initial, listeners: new Set(), subscriptions: 0 };
  return {
    state,
    linking: {
      current: () => state.url,
      subscribe(listener) {
        state.subscriptions++;
        state.listeners.add(listener);
        return () => state.listeners.delete(listener);
      },
    },
    deliver(url) {
      state.url = url;
      for (const listener of [...state.listeners]) listener(url);
    },
  };
}

test("getLinkingURL works unbound, as the library's useLinkingURL passes it", () => {
  const roku = platform("journey://start?x=1");
  const module = createExpoLinking(roku);
  assert.ok(module instanceof NativeModule);
  const { getLinkingURL } = module;
  assert.equal(getLinkingURL(), "journey://start?x=1");
  assert.equal(createExpoLinking(platform(null)).getLinkingURL(), null);
});

test("clearInitialURL forgets the launch link until a new one arrives", () => {
  const roku = platform("journey://launch");
  const module = createExpoLinking(roku);
  const { clearInitialURL, getLinkingURL } = module;
  clearInitialURL();
  assert.equal(getLinkingURL(), null);
  const seen = [];
  const subscription = module.addListener("onURLReceived", (event) => seen.push(event));
  roku.deliver("journey://later");
  assert.equal(getLinkingURL(), "journey://later");
  // The same text delivered again after a clear counts as a new link.
  clearInitialURL();
  assert.equal(getLinkingURL(), null);
  roku.deliver("journey://later");
  assert.equal(getLinkingURL(), "journey://later");
  assert.deepEqual(seen, [{ url: "journey://later" }, { url: "journey://later" }]);
  subscription.remove();
});

test("the platform is subscribed to only while someone listens", () => {
  const roku = platform(null);
  const module = createExpoLinking(roku);
  assert.equal(roku.state.subscriptions, 0);
  const a = module.addListener("onURLReceived", () => {});
  const b = module.addListener("onURLReceived", () => {});
  assert.equal(roku.state.subscriptions, 1);
  assert.equal(roku.state.listeners.size, 1);
  a.remove();
  assert.equal(roku.state.listeners.size, 1);
  b.remove();
  assert.equal(roku.state.listeners.size, 0);
  module.addListener("onURLReceived", () => {}).remove();
  assert.equal(roku.state.subscriptions, 2);
  // An event the module does not have does not subscribe.
  module.addListener("other", () => {}).remove();
  assert.equal(roku.state.subscriptions, 2);
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-linking ${linking.version} on Roku`,
    { ExpoLinking: moduleTable, "react-native Linking": reactNativeLinking, modules: modules },
    count,
  );
});
