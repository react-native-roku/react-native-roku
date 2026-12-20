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
import createExpoWebBrowser from "./ExpoWebBrowser.ts";
import { resetWarnings } from "../shared/warn.ts";

const browser = library("expo-web-browser");

test("every ExpoWebBrowser member, native or read by the library, is classified", () => {
  const names = new Set(nativeMembers(browser.folder, "ExpoWebBrowser").keys());
  assert.ok(names.has("openBrowserAsync") && names.has("openAuthSessionAsync"), "parser guard");
  for (const name of membersRead(browser.read("build/WebBrowser.js"), "ExponentWebBrowser"))
    names.add(name);
  checkClassified("ExpoWebBrowser member", names, moduleTable);
  checkClassified(
    "module",
    new Set(
      [...browser.read("build/ExpoWebBrowser.js").matchAll(/requireNativeModule\('(\w+)'\)/g)].map(
        (m) => m[1],
      ),
    ),
    modules,
  );
});

test("opening a page resolves as cancelled and says so once; an auth session rejects", async () => {
  const module = createExpoWebBrowser();
  const warnings = [];
  const { warn } = console;
  console.warn = (...values) => warnings.push(values.join(" "));
  resetWarnings();
  try {
    assert.deepEqual(await module.openBrowserAsync("https://example.com", {}), { type: "cancel" });
    assert.deepEqual(await module.openBrowserAsync("https://example.com", {}), { type: "cancel" });
  } finally {
    console.warn = warn;
  }
  assert.equal(warnings.length, 1);
  await assert.rejects(module.openAuthSessionAsync("https://example.com", "app://done"), {
    code: "ERR_WEB_BROWSER_UNAVAILABLE",
  });
  assert.deepEqual(await module.dismissBrowser(), { type: "dismiss" });
  assert.equal(module.dismissAuthSession(), undefined);
  for (const name of ["warmUpAsync", "coolDownAsync", "mayInitWithUrlAsync"])
    assert.deepEqual(await module[name]("x"), {});
  assert.deepEqual(await module.getCustomTabsSupportingBrowsersAsync(), {
    browserPackages: [],
    servicePackages: [],
  });
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-web-browser ${browser.version} on Roku`,
    { ExpoWebBrowser: moduleTable, modules },
    count,
  );
});
