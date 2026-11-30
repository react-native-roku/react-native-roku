import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { build } from "esbuild";
import { appModules, readAppModules } from "./appModules.mjs";
import { rokuPlugin } from "./esbuild.mjs";
import metro from "./metro.cjs";

function app(t, modules) {
  const root = mkdtempSync(resolve(tmpdir(), "rnr-modules-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(resolve(root, "src/roku"), { recursive: true });
  writeFileSync(resolve(root, "package.json"), JSON.stringify({ name: "app", private: true }));
  writeFileSync(resolve(root, "src/roku/haptics.ts"), "export const trigger = () => 'roku';\n");
  // The installed library has Android code and no Roku adapter.
  const library = resolve(root, "node_modules/fake-haptics");
  mkdirSync(resolve(library, "android"), { recursive: true });
  writeFileSync(resolve(library, "android/build.gradle"), "");
  writeFileSync(
    resolve(library, "package.json"),
    JSON.stringify({ name: "fake-haptics", main: "index.js" }),
  );
  writeFileSync(resolve(library, "index.js"), "export const trigger = () => 'native';\n");
  writeFileSync(resolve(root, "roku.config.json"), JSON.stringify({ name: "App", modules }));
  return root;
}

test("an app maps a native library to its own Roku file for esbuild and Metro", async (t) => {
  const root = app(t, { "fake-haptics": "./src/roku/haptics.ts" });
  assert.deepEqual([...appModules(root)], [["fake-haptics", resolve(root, "src/roku/haptics.ts")]]);
  const result = await build({
    stdin: {
      contents: "import { trigger } from 'fake-haptics'; globalThis.out = trigger();",
      resolveDir: root,
    },
    bundle: true,
    write: false,
    format: "esm",
    logLevel: "silent",
    plugins: [rokuPlugin({ root, generatedDirectory: resolve(root, ".generated") })],
  });
  assert.match(result.outputFiles[0].text, /"roku"/);
  assert.doesNotMatch(result.outputFiles[0].text, /"native"/);
  const config = metro.withRoku({ projectRoot: root, resolver: {} }, { root });
  assert.deepEqual(
    config.resolver.resolveRequest(
      { originModulePath: resolve(root, "App.tsx") },
      "fake-haptics",
      "roku",
    ),
    {
      type: "sourceFile",
      filePath: resolve(root, "src/roku/haptics.ts"),
    },
  );
});

test("module mappings are package paths to files inside the app", (t) => {
  const root = app(t, {});
  const path = resolve(root, "roku.config.json");
  assert.equal(readAppModules(root, undefined, path).size, 0);
  for (const [modules, message] of [
    [["x"], /"modules" must map package import paths/],
    [{ "./local": "./src/roku/haptics.ts" }, /keys are package import paths/],
    [{ "react-native": "./src/roku/haptics.ts" }, /cannot replace "react-native"/],
    [{ "react-native-roku/metro": "./src/roku/haptics.ts" }, /part of the platform/],
    [{ "fake-haptics": "src/roku/haptics.ts" }, /must be a path in the app starting with "\.\/"/],
    [{ "fake-haptics": "./../outside.ts" }, /not a file inside the app/],
    [{ "fake-haptics": "./src/roku/missing.ts" }, /not a file inside the app/],
    [{ "fake-haptics": "./src/roku" }, /not a file inside the app/],
  ])
    assert.throws(() => readAppModules(root, modules, path), message, JSON.stringify(modules));
  assert.equal(readAppModules(root, { "@scope/pkg/sub": "./src/roku/haptics.ts" }, path).size, 1);
});
