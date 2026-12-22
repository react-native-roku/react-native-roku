import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { isValidElement } from "react";
import { rokuPlugin } from "./esbuild.mjs";
import { packageRoot } from "./index.mjs";
import { reactNavigationLeaf } from "../legacy/reactNavigation.mjs";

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

test("migration: the Roku bundle listens for Back and never touches the browser", async () => {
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

test("migration: Stack 6 forwards the legacy header-height hook from its own Elements context", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "roku-stack-six-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stack = join(root, "node_modules/@react-navigation/stack");
  const elements = join(stack, "node_modules/@react-navigation/elements");
  const packageEntry = (folder, name, version, contents) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "package.json"),
      JSON.stringify({ name, version, "react-native": "index.mjs" }),
    );
    writeFileSync(join(folder, "index.mjs"), contents);
  };
  packageEntry(
    stack,
    "@react-navigation/stack",
    "6.3.16",
    "export const createStackNavigator = () => 'stack';",
  );
  packageEntry(
    elements,
    "@react-navigation/elements",
    "1.3.17",
    "export const useHeaderHeight = () => 48;",
  );
  packageEntry(
    join(root, "node_modules/@react-navigation/elements"),
    "@react-navigation/elements",
    "2.0.0",
    "export const useHeaderHeight = () => 999;",
  );
  const entry = join(root, "screen.mjs");
  writeFileSync(
    entry,
    "import { createStackNavigator, useHeaderHeight } from '@react-navigation/stack'; export const result = [createStackNavigator(), useHeaderHeight()];",
  );
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    write: false,
    logLevel: "silent",
    plugins: [rokuPlugin({ root })],
  });
  const loaded = await import(
    "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64")
  );
  assert.deepEqual(loaded.result, ["stack", 48]);
  packageEntry(
    stack,
    "@react-navigation/stack",
    "7.0.0",
    "export const useHeaderHeight = () => 96;",
  );
  assert.equal(reactNavigationLeaf("@react-navigation/stack", entry, root), null);
});

test("migration: workspace navigation peers use the app's installation ahead of an outer project", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "rnr-navigation-workspace-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, "workspace/apps/tv");
  const shared = join(root, "workspace/packages/ui");
  mkdirSync(app, { recursive: true });
  mkdirSync(shared, { recursive: true });
  writeFileSync(join(app, "package.json"), "{}");
  const name = "@react-navigation/native";
  const install = (where) => {
    const pkg = join(where, "node_modules", name);
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name, main: "index.mjs" }));
    writeFileSync(join(pkg, "index.mjs"), "export const context = {};");
  };
  install(root);
  install(app);
  writeFileSync(join(shared, "view.mjs"), `export { context as fromWorkspace } from "${name}";`);
  const bundle = () =>
    build({
      stdin: {
        contents: `export { context as fromApp } from "${name}"; export { fromWorkspace } from "${join(shared, "view.mjs")}";`,
        resolveDir: app,
      },
      absWorkingDir: app,
      nodePaths: [join(app, "node_modules")],
      bundle: true,
      format: "esm",
      write: false,
      logLevel: "silent",
      plugins: [rokuPlugin({ root: app })],
    });
  const result = await bundle();
  const compiled = await import(
    "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64")
  );
  assert.equal(compiled.fromApp, compiled.fromWorkspace);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0].text, /React Navigation.*app/i);

  const { withRoku } = createRequire(import.meta.url)("./metro.cjs");
  const metro = withRoku({
    projectRoot: app,
    resolver: {
      resolveRequest(context) {
        return { type: "sourceFile", filePath: context.originModulePath };
      },
    },
  });
  const consoleWarning = t.mock.method(console, "warn", () => {});
  const context = { originModulePath: join(shared, "view.mjs") };
  const metroResolve = (platform) =>
    metro.resolver.resolveRequest(context, name, platform).filePath;
  assert.equal(metroResolve("roku"), join(app, "package.json"));
  assert.equal(metroResolve("roku"), join(app, "package.json"));
  assert.equal(metroResolve("android"), context.originModulePath);
  assert.equal(consoleWarning.mock.callCount(), 1);

  install(shared);
  const local = await bundle();
  const privateCopy = await import(
    "data:text/javascript;base64," + Buffer.from(local.outputFiles[0].text).toString("base64")
  );
  assert.notEqual(privateCopy.fromApp, privateCopy.fromWorkspace);
  assert.deepEqual(local.warnings, []);
  assert.equal(metroResolve("roku"), context.originModulePath);
});
