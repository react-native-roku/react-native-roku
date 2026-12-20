import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { library } from "./testSupport.mjs";
import { names } from "./coverage.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const section = manifest["react-native-roku"];
const lib = library();

test("the package is a companion for the library and declares only module and view names", () => {
  assert.equal(section.for, lib.name);
  assert.deepEqual(Object.keys(section).sort(), ["for", "nativeComponents", "nativeModules"]);
  assert.ok(lib.name in manifest.peerDependencies);
});

test("every declared path starts with ./roku/, exists and is shipped", () => {
  for (const group of ["nativeModules", "nativeComponents"])
    for (const [name, path] of Object.entries(section[group])) {
      assert.ok(path.startsWith("./roku/"), `${group} ${name}: ${path}`);
      assert.ok(existsSync(join(root, path)), `${group} ${name}: ${path} is missing`);
      assert.ok(manifest.files.includes("roku"));
    }
});

test("the declared names are exactly the native names the coverage file classifies", () => {
  const declared = [
    ...Object.keys(section.nativeModules),
    ...Object.keys(section.nativeComponents),
  ].sort();
  assert.deepEqual(declared, Object.keys(names).sort());
});

test("the installed library is inside the peer range (the version this package was checked against)", () => {
  const range = manifest.peerDependencies[lib.name];
  const [, minor, patch] =
    /^~(\d+\.\d+)\.(\d+)$/.exec(range) ?? assert.fail(`expected ~x.y.z, got ${range}`);
  const [major, installedMinor, installedPatch] = lib.version.split(".");
  assert.equal(`${major}.${installedMinor}`, minor, `${lib.version} is outside ${range}`);
  assert.ok(Number(installedPatch) >= Number(patch), `${lib.version} is outside ${range}`);
});

test("the Roku files import only react, react-native, and this package's own files", () => {
  for (const file of readdirSync(join(root, "roku")).filter((name) => /\.tsx?$/.test(name))) {
    const source = readFileSync(join(root, "roku", file), "utf8");
    for (const match of source.matchAll(/^(?:import|export)\b[^;]*?from\s+["']([^"']+)["']/gms)) {
      const specifier = match[1];
      assert.ok(
        specifier === "react" ||
          specifier === "react-native" ||
          /^\.\/[\w.]+\.tsx?$/.test(specifier),
        `${file} imports ${specifier}`,
      );
    }
  }
});
