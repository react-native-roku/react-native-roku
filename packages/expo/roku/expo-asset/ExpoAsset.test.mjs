import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClassified,
  library,
  membersRead,
  nativeMembers,
  printCounts,
} from "../shared/testSupport.mjs";
import { count, module as moduleTable, modules, updates } from "./coverage.ts";
import createExpoAsset from "./ExpoAsset.ts";

const asset = library("expo-asset");

test("every ExpoAsset member, native or read by the library, is classified", () => {
  const names = new Set(nativeMembers(asset.folder, "ExpoAsset").keys());
  assert.ok(names.has("downloadAsync"), "parser guard");
  for (const name of membersRead(asset.read("build/ExpoAsset.js"), "AssetModule")) names.add(name);
  checkClassified("ExpoAsset member", names, moduleTable);
});

test("every ExpoUpdates member and module the library reads is classified", () => {
  const platform = asset.read("build/PlatformUtils.js");
  const names = membersRead(platform, "ExpoUpdates");
  assert.ok(names.has("isEnabled"), "parser guard");
  checkClassified("ExpoUpdates member", names, updates);
  const modulesRead = new Set([
    ...[...platform.matchAll(/require(?:Optional)?NativeModule\('(\w+)'\)/g)].map((m) => m[1]),
    ...[...asset.read("build/AssetSources.js").matchAll(/NativeModules\['(\w+)'\]/g)].map(
      (m) => m[1],
    ),
    ...[...asset.read("build/ExpoAsset.js").matchAll(/requireNativeModule\('(\w+)'\)/g)].map(
      (m) => m[1],
    ),
  ]);
  checkClassified("module", modulesRead, modules);
});

test("downloadAsync answers the address it was given, as the packaged assets need", async () => {
  const module = createExpoAsset();
  assert.equal(
    await module.downloadAsync("pkg:/images/logo.png", null, "png"),
    "pkg:/images/logo.png",
  );
  assert.equal(
    await module.downloadAsync("https://example.com/a.jpg", "abc", "jpg"),
    "https://example.com/a.jpg",
  );
});

test("prints the library's Roku health number", () => {
  printCounts(
    `expo-asset ${asset.version} on Roku`,
    { ExpoAsset: moduleTable, "ExpoUpdates reads": updates, modules },
    count,
  );
});

test("the .native resolver files take react-native's own resolver, which is why nativeFiles is false", () => {
  assert.match(
    asset.read("build/AssetSourceResolver.native.js"),
    /react-native\/unstable-internals-do-not-use/,
  );
  assert.match(asset.read("build/resolveAssetSource.native.js"), /Image\.resolveAssetSource/);
  assert.match(asset.read("build/AssetSourceResolver.js"), /PixelRatio/);
});
