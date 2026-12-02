import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  adapterModules,
  resolveAdapter,
  prepareNativeComponents,
  runtimeInputs,
} from "./index.mjs";
test("public adapter manifest resolves every supported integration", () => {
  assert.equal(Object.keys(adapterModules).length, 63);
  for (const name of [
    "@react-native-community/slider",
    "@react-native-clipboard/clipboard",
    "react-native-permissions",
    "react-native-sound",
    "expo-router/head",
    "expo-router/react-navigation",
    "expo-router/unstable-native-tabs",
    "react-native-keyevent",
    "react-native-gesture-handler/ReanimatedSwipeable",
    "react-native-gesture-handler/Swipeable",
    "react-native-nitro-modules",
    "react-native-svg/css",
    "react-native-keyboard-controller",
    "@react-native-masked-view/masked-view",
    "react-native-encrypted-storage",
  ])
    assert.ok(adapterModules[name], name);
  assert.ok(adapterModules["react-native-video"]);
  for (const name of Object.keys(adapterModules)) assert.ok(resolveAdapter(name));
  assert.equal(resolveAdapter("unsupported-native-module"), null);
});
test("native package assets use one registration manifest and generate consumer imports", (t) => {
  const directory = mkdtempSync(resolve(tmpdir(), "roku-native-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const result = prepareNativeComponents(directory);
  assert.equal(result.files.length, Object.keys(result.components).length * 2);
  assert.equal(result.components.TestChannelStore, "RNRTestChannelStore");
  assert.equal(result.components.FileTask, "RNRFileTask");
  const imports = readFileSync(resolve(directory, "nativeComponents.ts"), "utf8");
  for (const name of Object.values(result.components)) {
    assert.match(imports, new RegExp(name + "\\.xml"));
    assert.match(
      readFileSync(resolve(directory, "native-components", name + ".xml"), "utf8"),
      new RegExp('name="' + name + '"'),
    );
  }
  assert.doesNotMatch(imports, /from ["'](?:\.\.\/|\/)/);
});
test("fingerprint contains implementation, build and native sources in stable order", () => {
  const values = runtimeInputs();
  assert.deepEqual(values, runtimeInputs());
  for (const prefix of ["src/", "build/", "native/"])
    assert.ok(values.some((value) => value.path.startsWith(prefix)));
  assert.ok(values.every((value) => /^[a-f0-9]{64}$/.test(value.sha256)));
});
test("subpaths of an adapted package fail the Roku build with a clear message", async () => {
  const { adaptedPackageOf } = await import("./index.mjs");
  assert.equal(adaptedPackageOf("react-native-screens/native-stack"), "react-native-screens");
  assert.equal(adaptedPackageOf("expo/fetch"), "expo");
  assert.equal(adaptedPackageOf("react-native-screens"), null);
  assert.equal(adaptedPackageOf("react-native/Libraries/Utilities/Platform"), null);
  assert.equal(adaptedPackageOf("expo-routerx/a"), null);
  const { build } = await import("esbuild");
  const { rokuPlugin } = await import("./esbuild.mjs");
  const root = mkdtempSync(resolve(tmpdir(), "roku-subpath-"));
  try {
    writeFileSync(resolve(root, "package.json"), '{"name":"app","private":true}');
    writeFileSync(resolve(root, "entry.js"), 'import "react-native-screens/native-stack";\n');
    await assert.rejects(
      build({
        absWorkingDir: root,
        entryPoints: ["entry.js"],
        bundle: true,
        write: false,
        logLevel: "silent",
        plugins: [rokuPlugin({ root })],
      }),
      /react-native-screens\/native-stack \(from .*entry\.js\) is part of react-native-screens, which the Roku build replaces with its adapter/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("package.json of Reanimated and Worklets resolves to the reviewed version, not to the native library", async () => {
  const { adapterSubpaths } = await import("./index.mjs");
  const registry = JSON.parse(
    readFileSync(new URL("../compatibility/registry.json", import.meta.url), "utf8"),
  ).modules;
  for (const name of ["react-native-reanimated", "react-native-worklets"]) {
    const file = resolveAdapter(`${name}/package.json`);
    assert.ok(file && file.endsWith(".json"));
    assert.equal(adapterSubpaths[`${name}/package.json`].startsWith("react-native-roku/"), true);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
      name,
      version: registry[name].version,
    });
  }
  // Other subpaths of an adapted package still fail with the explanation.
  assert.equal(resolveAdapter("react-native-reanimated/plugin"), null);
});
