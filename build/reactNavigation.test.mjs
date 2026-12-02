import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { isValidElement } from "react";
import { rokuPlugin } from "./esbuild.mjs";
import { packageRoot } from "./index.mjs";
import { reactNavigationLeaf } from "./reactNavigation.mjs";

function fakePackage() {
  const root = mkdtempSync(join(tmpdir(), "rnr-navigation-"));
  const lib = join(root, "node_modules/@react-navigation/native/lib/module");
  mkdirSync(lib, { recursive: true });
  for (const name of [
    "useBackButton.js",
    "useBackButton.native.js",
    "useLinking.js",
    "useLinking.native.js",
    "useDocumentTitle.js",
    "useDocumentTitle.native.js",
    "useLinkTo.js",
    "useLinkTo.native.js",
  ])
    writeFileSync(join(lib, name), "");
  return { root, lib, importer: join(lib, "NavigationContainer.js") };
}

test("takes the React Native variant of the three platform files", () => {
  const { root, lib, importer } = fakePackage();
  try {
    for (const name of ["useBackButton", "useDocumentTitle", "useLinking"]) {
      assert.equal(reactNavigationLeaf(`./${name}.js`, importer), join(lib, `${name}.native.js`));
      // Older versions import the file without its extension.
      assert.equal(reactNavigationLeaf(`./${name}`, importer), join(lib, `${name}.native.js`));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("takes the React Native variant from the src folder React Navigation 6 points its react-native entry at", () => {
  const root = mkdtempSync(join(tmpdir(), "roku-navigation-src-"));
  try {
    const src = join(root, "node_modules/@react-navigation/native/src");
    mkdirSync(src, { recursive: true });
    for (const name of ["useDocumentTitle.tsx", "useDocumentTitle.native.tsx"])
      writeFileSync(join(src, name), "");
    assert.equal(
      reactNavigationLeaf("./useDocumentTitle", join(src, "NavigationContainer.tsx")),
      join(src, "useDocumentTitle.native.tsx"),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("leaves every other file, package and import alone", () => {
  const { root, importer } = fakePackage();
  try {
    // Another platform file of the same package stays on its portable variant.
    assert.equal(reactNavigationLeaf("./useLinkTo.js", importer), null);
    assert.equal(reactNavigationLeaf("react-native", importer), null);
    assert.equal(reactNavigationLeaf("@react-navigation/core", importer), null);
    assert.equal(reactNavigationLeaf("./useBackButton.js", ""), null);
    // The same file name in another package is not touched.
    assert.equal(
      reactNavigationLeaf("./useBackButton.js", join(root, "node_modules/other/lib/index.js")),
      null,
    );
    assert.equal(
      reactNavigationLeaf(
        "./useBackButton.js",
        join(root, "node_modules/@react-navigation/core/lib/module/index.js"),
      ),
      null,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the Roku bundle listens for Back and never touches the browser", async () => {
  const result = await build({
    stdin: {
      contents:
        'import { NavigationContainer } from "@react-navigation/native"; globalThis.x = NavigationContainer;',
      resolveDir: packageRoot,
      loader: "js",
    },
    absWorkingDir: packageRoot,
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    jsx: "automatic",
    logLevel: "silent",
    plugins: [rokuPlugin({ root: packageRoot })],
  });
  const code = result.outputFiles[0].text;
  assert.match(code, /BackHandler\.addEventListener\("hardwareBackPress"/);
  assert.doesNotMatch(code, /document\.title/);
  assert.doesNotMatch(code, /window\.history/);
});

test("preserves both native stack export shapes and the platform file selected by the app", async () => {
  const { root } = fakePackage();
  try {
    const views = join(root, "node_modules/@react-navigation/native-stack/src/views");
    mkdirSync(views, { recursive: true });
    const importer = join(views, "../navigators/createNativeStackNavigator.tsx");
    for (const [suffix, shape] of [
      ["", "export default"],
      [".native", "export"],
    ]) {
      writeFileSync(
        join(views, "NativeStackView" + suffix + ".tsx"),
        shape + " function NativeStackView(){ return " + JSON.stringify("view" + suffix) + "; }",
      );
    }
    for (const [order, marker] of [
      [undefined, "view"],
      [{ dependencies: [".native", ""] }, "view.native"],
    ]) {
      const file = reactNavigationLeaf("../views/NativeStackView", importer, root, order);
      const result = await build({
        entryPoints: [file],
        bundle: true,
        write: false,
        format: "esm",
        platform: "node",
        define: { __DEV__: "false", "process.env.NODE_ENV": '"production"' },
      });
      const module = await import(
        "data:text/javascript;base64," +
          Buffer.from(result.outputFiles[0].contents).toString("base64")
      );
      assert.equal(module.default, module.NativeStackView);
      const home = { options: { presentation: "card" } };
      const modal = { options: { presentation: "transparentModal" } };
      const props = { descriptors: { home, modal } };
      const view = module.NativeStackView(props);
      assert.ok(isValidElement(view));
      assert.equal(view.type(view.props), marker);
      assert.equal(view.props.descriptors.home, home);
      assert.equal(view.props.descriptors.modal.options.presentation, "card");
      assert.equal(modal.options.presentation, "transparentModal");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
