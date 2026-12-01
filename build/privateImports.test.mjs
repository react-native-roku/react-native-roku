import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";
import { packageRoot } from "./index.mjs";
import { rokuPlugin } from "./esbuild.mjs";
import { privateImportAdapters, resolvePrivateImport } from "./privateImports.mjs";

test("every private import adapter points at a file, and other imports have none", () => {
  for (const name of Object.keys(privateImportAdapters)) {
    const path = resolvePrivateImport(name);
    assert.ok(path && existsSync(path), name);
    assert.equal(resolvePrivateImport(name + ".js"), path);
  }
  assert.equal(resolvePrivateImport("react-native/Libraries/Unknown"), null);
  assert.equal(resolvePrivateImport("react-native/Libraries/toString"), null);
});

test("a library that imports codegenNativeComponent from React Native's internals builds", async () => {
  const result = await build({
    stdin: {
      contents:
        'import codegenNativeComponent from "react-native/Libraries/Utilities/codegenNativeComponent";' +
        'import resolveAssetSource from "react-native/Libraries/Image/resolveAssetSource";' +
        "export const Blur = codegenNativeComponent('BlurView'); export {resolveAssetSource};",
      resolveDir: packageRoot,
    },
    write: false,
    bundle: true,
    format: "esm",
    platform: "neutral",
    plugins: [rokuPlugin({ root: packageRoot })],
    logLevel: "silent",
    metafile: true,
  });
  const inputs = Object.keys(result.metafile.inputs);
  assert.ok(inputs.some((path) => path.endsWith("privateImports/codegenNativeComponent.ts")));
  assert.ok(inputs.some((path) => path.endsWith("src/react-native/nativeRegistry.ts")));
});
