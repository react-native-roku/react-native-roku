import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";
import { packageRoot } from "./index.mjs";
import { rokuPlugin } from "./esbuild.mjs";
import { withRoku } from "./metro.cjs";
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

test("libraries that read React Native's other internals build against Roku's versions", async () => {
  const names = [
    "react-native/Libraries/Utilities/binaryToBase64",
    "react-native/Libraries/NativeComponent/NativeComponentRegistry",
    "react-native/Libraries/NativeComponent/ViewConfigIgnore",
    "react-native/Libraries/vendor/emitter/EventEmitter",
    "react-native/Libraries/Core/ExceptionsManager",
    "react-native/Libraries/Core/Devtools/parseErrorStack",
    "react-native/Libraries/Core/Devtools/symbolicateStackTrace",
    "react-native/Libraries/Core/Devtools/getDevServer",
    "react-native/Libraries/BatchedBridge/BatchedBridge",
    "react-native/Libraries/Promise",
    "react-native/Libraries/Utilities/PolyfillFunctions",
    "react-native/package.json",
    "react-native/Libraries/Components/TextInput/TextInputState",
  ];
  const result = await build({
    stdin: {
      contents:
        names.map((name, index) => `import * as m${index} from ${JSON.stringify(name)};`).join("") +
        `export const all = [${names.map((_, index) => `m${index}`).join(",")}];`,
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
  for (const file of [
    "binaryToBase64.ts",
    "NativeComponentRegistry.ts",
    "EventEmitter.ts",
    "ExceptionsManager.ts",
    "parseErrorStack.ts",
    "reactNativePackage.ts",
    "TextInputState.ts",
  ])
    assert.ok(
      inputs.some((path) => path.endsWith("privateImports/" + file)),
      file,
    );
});

test("RN TV declaration-only side-effect imports leave no runtime work", async () => {
  const names = ["react-native/tvos-types.d", "react-native/tvos-types.d.ts"];
  const metro = withRoku({ projectRoot: packageRoot }).resolver.resolveRequest;
  const fallback = { type: "sourceFile", filePath: "native-resolver" };
  for (const name of names) {
    const context = { originModulePath: packageRoot + "/entry.ts", resolveRequest: () => fallback };
    const source = metro(context, name, "roku");
    assert.match(source.filePath, /privateImports[/\\]tvosTypes[.]ts$/);
    assert.equal(metro(context, name, "ios"), fallback);
  }
  const result = await build({
    stdin: {
      contents:
        names.map((name) => `import ${JSON.stringify(name)};`).join("\n") +
        "export const value=42;",
      resolveDir: packageRoot,
    },
    write: false,
    bundle: true,
    format: "esm",
    platform: "neutral",
    plugins: [rokuPlugin({ root: packageRoot })],
    logLevel: "silent",
  });
  const output = result.outputFiles[0].text;
  const actual = await import(
    "data:text/javascript;base64," + Buffer.from(output).toString("base64")
  );
  assert.equal(actual.value, 42);
});

test("the old tvOS TVEventHandler path uses the canonical remote event source", async () => {
  const name = "react-native/Libraries/Components/TV/TVEventHandler";
  const result = await build({
    stdin: {
      contents: `import { TVEventHandler } from "react-native";
        const privateHandler = require(${JSON.stringify(name)}).default;
        export const same = privateHandler === TVEventHandler;
        export const addListener = typeof privateHandler.addListener;`,
      resolveDir: packageRoot,
    },
    write: false,
    bundle: true,
    format: "esm",
    platform: "neutral",
    plugins: [rokuPlugin({ root: packageRoot })],
    logLevel: "silent",
  });
  const output = result.outputFiles[0].text;
  const actual = await import(
    "data:text/javascript;base64," + Buffer.from(output).toString("base64")
  );
  assert.equal(actual.same, true);
  assert.equal(actual.addListener, "function");
  const metro = withRoku({ projectRoot: packageRoot }).resolver.resolveRequest;
  assert.equal(
    metro({ originModulePath: packageRoot + "/entry.ts" }, name, "roku").filePath,
    resolvePrivateImport(name),
  );
});

test("the React Native welcome screen can call its browser helper on Roku", async (t) => {
  const name = "react-native/Libraries/Core/Devtools/openURLInBrowser";
  const result = await build({
    stdin: {
      contents: `export { default as openURLInBrowser } from ${JSON.stringify(name)};`,
      resolveDir: packageRoot,
    },
    write: false,
    bundle: true,
    format: "esm",
    platform: "neutral",
    plugins: [rokuPlugin({ root: packageRoot })],
    define: { __DEV__: "true" },
    logLevel: "silent",
  });
  const { openURLInBrowser } = await import(
    "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64")
  );
  const warnings = [];
  t.mock.method(console, "warn", (...args) => warnings.push(args));
  assert.equal(openURLInBrowser("https://reactnative.dev/"), undefined);
  assert.equal(openURLInBrowser("https://reactnative.dev/docs/getting-started"), undefined);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][0], "C21_WEB_BROWSER");
  const metro = withRoku({ projectRoot: packageRoot }).resolver.resolveRequest;
  assert.equal(
    metro({ originModulePath: packageRoot + "/entry.ts" }, name, "roku").filePath,
    resolvePrivateImport(name),
  );
});

test("both bundlers provide the legacy New App Screen color palette", async () => {
  const specifier = "react-native/Libraries/NewAppScreen";
  const result = await build({
    stdin: {
      contents: `export { Colors } from ${JSON.stringify(specifier)};`,
      resolveDir: packageRoot,
    },
    write: false,
    bundle: true,
    format: "esm",
    platform: "neutral",
    plugins: [rokuPlugin({ root: packageRoot })],
    logLevel: "silent",
  });
  const output = result.outputFiles[0].text;
  const { Colors } = await import(
    "data:text/javascript;base64," + Buffer.from(output).toString("base64")
  );
  assert.deepEqual(Colors, {
    primary: "#1292B4",
    white: "#FFF",
    lighter: "#F3F3F3",
    light: "#DAE1E7",
    dark: "#444",
    black: "#000",
  });
  const metro = withRoku({ projectRoot: packageRoot }).resolver.resolveRequest;
  assert.equal(
    metro({ originModulePath: packageRoot + "/entry.ts" }, specifier, "roku").filePath,
    resolvePrivateImport(specifier),
  );
});
