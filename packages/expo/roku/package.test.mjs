import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { library } from "./shared/testSupport.mjs";
import { ABSENT_MODULES } from "./expo-modules-core/modules.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const libraries = manifest["react-native-roku"].libraries;

function paths(section) {
  const found = [];
  for (const group of ["nativeModules", "nativeComponents", "files"])
    for (const [name, path] of Object.entries(section[group] ?? {}))
      if (path !== null) found.push([group, name, path]);
  if (typeof section.setup === "string") found.push(["setup", "setup", section.setup]);
  return found;
}

test("every companion path in package.json exists, starts with ./ and is shipped", () => {
  for (const [name, section] of Object.entries(libraries))
    for (const [group, key, path] of paths(section)) {
      assert.ok(path.startsWith("./roku/"), `${name} ${group} ${key}: ${path}`);
      assert.ok(existsSync(join(root, path)), `${name} ${group} ${key}: ${path} is missing`);
    }
});

test("every library section names a library that is a peer dependency", () => {
  for (const name of Object.keys(libraries)) assert.ok(name in manifest.peerDependencies, name);
});

test("the names declared absent, across all sections, are exactly the names the expo.modules rule treats as absent", () => {
  const nulls = Object.values(libraries)
    .flatMap((section) => Object.entries(section.nativeModules ?? {}))
    .filter(([, path]) => path === null)
    .map(([name]) => name)
    .sort();
  assert.deepEqual(nulls, [...ABSENT_MODULES].sort());
});

test("a name is declared absent in the section of the library that probes for it", () => {
  assert.equal(libraries["expo-status-bar"].nativeModules.ExpoStatusBar, null);
  assert.ok(!("ExpoStatusBar" in libraries["expo-modules-core"].nativeModules));
});

test("every files key is a file in the real library (no extension) and nativeFiles is a boolean", () => {
  for (const [name, section] of Object.entries(libraries)) {
    const real = library(name);
    for (const key of Object.keys(section.files ?? {}))
      assert.ok(
        existsSync(join(real.folder, `${key}.js`)),
        `${name}: ${key}.js is not in the library`,
      );
    if ("nativeFiles" in section) assert.equal(section.nativeFiles, false);
  }
});

test("the section whose module reads platform.appManifest declares appManifest: true", () => {
  assert.match(
    readFileSync(join(root, "roku/expo-constants/ExponentConstants.ts"), "utf8"),
    /platform\.appManifest/,
  );
  assert.equal(libraries["expo-constants"].appManifest, true);
});
