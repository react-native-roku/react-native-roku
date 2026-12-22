import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { addRokuToProject, nextSteps, planRokuAddition, preparePnpmWorkspace } from "./add.mjs";
import { packageRoot } from "./index.mjs";

const cli = resolve(packageRoot, "bin/react-native-roku.mjs");
const { fonts: starterFontConfig } = JSON.parse(
  readFileSync(resolve(packageRoot, "examples/hello-roku/roku.config.json"), "utf8"),
);
const { variants, ...starterFonts } = starterFontConfig;
const withoutFonts = ({ colorDefaults, fonts, ...config }) => {
  assert.equal(colorDefaults, "light");
  assert.deepEqual(fonts, starterFonts);
  return config;
};

function app(files) {
  const root = mkdtempSync(join(tmpdir(), "roku-add-"));
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(
      join(root, path),
      typeof contents === "string" ? contents : JSON.stringify(contents, null, 2),
    );
  }
  return root;
}
const reactNativeTemplate = {
  "package.json": {
    name: "MyTVApp",
    version: "0.0.1",
    private: true,
    scripts: { start: "react-native start", "roku:dev": "custom" },
    dependencies: { react: "19.2.8", "react-native": "npm:react-native-tvos@0.86.2-0" },
    devDependencies: { esbuild: "0.27.0" },
  },
  "app.json": { name: "MyTVApp", displayName: "My TV App" },
  "index.js":
    "import { AppRegistry } from 'react-native';\nimport App from './App';\nimport { name as appName } from './app.json';\n\nAppRegistry.registerComponent(appName, () => App);\n",
  "App.tsx": "export default function App() { return null; }\n",
  ".gitignore": "node_modules/\n",
  "package-lock.json": "{}",
};

test("add configures a React Native CLI app's AppRegistry entry and keeps existing values", (t) => {
  const root = app(reactNativeTemplate);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = addRokuToProject(root, { packageSpecifier: "file:/tmp/rnr.tgz" });
  assert.deepEqual(JSON.parse(readFileSync(join(root, "roku.config.json"), "utf8")), {
    name: "MyTVApp",
    displayName: "My TV App",
    entry: "index.js",
    entryMode: "registry",
    colorDefaults: "light",
    fonts: starterFonts,
  });
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.equal(manifest.dependencies["react-native-roku"], "file:/tmp/rnr.tgz");
  for (const owned of [
    "@roku-sdk/rsg-ts",
    "@roku-sdk/tooling",
    "@roku-sdk/dev-tools",
    "@expo-google-fonts/inter",
  ]) {
    assert.equal(manifest.dependencies[owned], undefined);
    assert.equal(manifest.devDependencies[owned], undefined);
  }
  // Existing values are never replaced.
  assert.equal(manifest.devDependencies.esbuild, "0.27.0");
  assert.equal(manifest.devDependencies["@types/react"], "19.3.3");
  assert.equal(manifest.scripts["roku:dev"], "custom");
  assert.equal(manifest.scripts["roku:run"], "react-native-roku run");
  assert.equal(result.manager, "npm");
  assert.match(
    readFileSync(join(root, ".gitignore"), "utf8"),
    /^node_modules\/\n\n# react-native-roku build output\n\.roku\/\ndist\/roku-app\*\.zip\n$/,
  );
  // A second add refuses instead of overwriting the configuration.
  assert.throws(() => addRokuToProject(root), /already has a Roku configuration/);
});

test("add reads a literal registration key, and refuses one that cannot be a Roku name", (t) => {
  const literal = app({
    "package.json": { name: "x" },
    "index.tsx": "AppRegistry.registerComponent('Catalog', () => App);",
  });
  const dashed = app({
    "package.json": { name: "x" },
    "index.js": 'AppRegistry.registerComponent("my-app", () => App);',
  });
  t.after(() => {
    rmSync(literal, { recursive: true, force: true });
    rmSync(dashed, { recursive: true, force: true });
  });
  assert.deepEqual(withoutFonts(planRokuAddition(literal).config), {
    name: "Catalog",
    entry: "index.tsx",
    entryMode: "registry",
  });
  assert.throws(() => planRokuAddition(dashed), /registers itself as "my-app"/);
  assert.throws(
    () => planRokuAddition(literal, { name: "Other" }),
    /differs from the registration key "Catalog"/,
  );
});

test("add builds an Expo root component, or a lone App component, in component mode", (t) => {
  const expo = app({
    "package.json": { name: "@acme/tv-guide", dependencies: { react: "19.1.0" } },
    "index.ts":
      "import { registerRootComponent } from 'expo';\nimport App from './src/App';\nregisterRootComponent(App);\n",
    "src/App.tsx": "export default function App() { return null; }\n",
    "metro.config.js": "module.exports = {};\n",
  });
  const lone = app({
    "package.json": { name: "lone" },
    "src/App.jsx": "export default () => null;",
  });
  t.after(() => {
    rmSync(expo, { recursive: true, force: true });
    rmSync(lone, { recursive: true, force: true });
  });
  const plan = planRokuAddition(expo);
  assert.deepEqual(withoutFonts(plan.config), { name: "TvGuide", entry: "src/App.tsx" });
  assert.equal(plan.notes.length, 3);
  assert.match(plan.notes.join("\n"), /registerRootComponent/);
  assert.match(plan.notes.join("\n"), /React 19\.3\.0; this app uses 19\.1\.0/);
  assert.match(plan.notes.join("\n"), /"bundler": "metro"/);
  assert.deepEqual(withoutFonts(planRokuAddition(lone).config), {
    name: "Lone",
    entry: "src/App.jsx",
  });
});

test("add checks the installed Expo Router plugin and allows an explicit component", (t) => {
  const root = app({
    "package.json": { name: "expo-template-default", main: "expo-router/entry" },
    "app.json": { expo: { name: "HelloWorld" } },
    "src/app/index.tsx": "export default () => null;",
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.throws(() => planRokuAddition(root), /Roku-enabled/);
  const dir = resolve(root, "node_modules/expo-router");
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "package.json"), "{}");
  assert.throws(() => planRokuAddition(root), /Roku-enabled/);
  writeFileSync(
    resolve(dir, "package.json"),
    JSON.stringify({ "react-native-roku": { buildPlugin: "./routes.mjs" } }),
  );
  writeFileSync(resolve(dir, "routes.mjs"), "throw Error('planning must not run this file')");
  const { fonts, ...config } = planRokuAddition(root).config;
  assert.deepEqual(config, {
    buildPlugins: ["expo-router"],
    name: "HelloWorld",
    entry: "expo-router/entry",
    colorDefaults: "light",
  });
  const { MonospaceRegular, MonospaceBold, ...otherFaces } = fonts.assets;
  assert.deepEqual(otherFaces, starterFonts.assets);
  for (const [face, file] of [
    [MonospaceRegular, "SourceCodePro-Regular.ttf"],
    [MonospaceBold, "SourceCodePro-Bold.ttf"],
  ]) {
    assert.equal(face, `./node_modules/react-native-roku/build/fonts/${file}`);
    assert.ok(existsSync(resolve(packageRoot, "build/fonts", file)));
  }
  assert.deepEqual(fonts.families.monospace.normal, {
    400: "MonospaceRegular",
    700: "MonospaceBold",
  });
  assert.deepEqual(withoutFonts(planRokuAddition(root, { entry: "src/app/index.tsx" }).config), {
    name: "HelloWorld",
    entry: "src/app/index.tsx",
  });
});

test("add explains what is missing outside an app", (t) => {
  const empty = mkdtempSync(join(tmpdir(), "roku-add-empty-"));
  const nothing = app({ "package.json": { name: "nothing" } });
  t.after(() => {
    rmSync(empty, { recursive: true, force: true });
    rmSync(nothing, { recursive: true, force: true });
  });
  assert.throws(() => planRokuAddition(empty), /There is no package.json/);
  assert.throws(() => planRokuAddition(nothing), /Pass --entry=<file>/);
});

test("next steps use the project's package manager", () => {
  assert.match(nextSteps("npm").join("\n"), /npm install[\s\S]*npm run roku:dev/);
  assert.match(nextSteps("yarn").join("\n"), /yarn install[\s\S]*yarn roku:dev/);
  assert.match(nextSteps("pnpm").join("\n"), /pnpm install[\s\S]*pnpm roku:dev/);
});

test("the add command prints what it changed and the next steps", (t) => {
  const root = app(reactNativeTemplate);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [cli, "add", "--package=file:/tmp/rnr.tgz"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Added Roku to MyTVApp: AppRegistry entry index\.js\./);
  assert.match(result.stdout, /npm run roku:run/);
  const unknown = spawnSync(process.execPath, [cli, "add", "--force"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown option "--force"/);
});

test("add prepares pnpm's workspace for the Roku build without overriding a chosen linker", (t) => {
  const fresh = app({ "package.json": { name: "x" } });
  const existing = app({
    "package.json": { name: "x" },
    "pnpm-workspace.yaml": "packages:\n  - apps/*\nallowBuilds:\n  esbuild: false\n",
  });
  const isolated = app({ "package.json": { name: "x" }, ".npmrc": "node-linker=isolated\n" });
  t.after(() => {
    for (const root of [fresh, existing, isolated]) rmSync(root, { recursive: true, force: true });
  });
  assert.deepEqual(preparePnpmWorkspace(fresh).changes, [
    "nodeLinker: hoisted",
    "allowBuilds for the Roku tooling",
  ]);
  assert.equal(
    readFileSync(join(fresh, "pnpm-workspace.yaml"), "utf8"),
    'nodeLinker: hoisted\nallowBuilds:\n  "@roku-sdk/tooling": true\n  esbuild: true\n  "@parcel/watcher": false\n',
  );
  // A second run finds everything in place.
  assert.deepEqual(preparePnpmWorkspace(fresh), { changes: [], notes: [] });
  // An existing allowBuilds block gains only the missing entries; esbuild keeps its value.
  preparePnpmWorkspace(existing);
  assert.equal(
    readFileSync(join(existing, "pnpm-workspace.yaml"), "utf8"),
    'nodeLinker: hoisted\npackages:\n  - apps/*\nallowBuilds:\n  "@roku-sdk/tooling": true\n  "@parcel/watcher": false\n  esbuild: false\n',
  );
  const chosen = preparePnpmWorkspace(isolated);
  assert.deepEqual(chosen.changes, ["allowBuilds for the Roku tooling"]);
  assert.match(chosen.notes.join("\n"), /node linker to "isolated"/);
  assert.doesNotMatch(readFileSync(join(isolated, "pnpm-workspace.yaml"), "utf8"), /nodeLinker/);
});

test("add reads only allowBuilds entries, keeps a YAML document marker, and respects a monorepo", (t) => {
  const listed = app({
    "package.json": { name: "x" },
    "pnpm-workspace.yaml":
      '---\ncatalog:\n  esbuild: ^0.25.0\noverrides:\n  "@roku-sdk/tooling": 2.19.1\n',
  });
  const monorepo = app({
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "pnpm-lock.yaml": "",
    "apps/tv/package.json": { name: "tv" },
    "apps/tv/App.tsx": "export default () => null;",
  });
  const npmMonorepo = app({
    "package-lock.json": "{}",
    "package.json": { name: "root", workspaces: ["apps/*"] },
    "apps/tv/package.json": { name: "tv" },
    "apps/tv/App.tsx": "export default () => null;",
  });
  t.after(() => {
    for (const root of [listed, monorepo, npmMonorepo])
      rmSync(root, { recursive: true, force: true });
  });
  assert.deepEqual(preparePnpmWorkspace(listed).changes, [
    "nodeLinker: hoisted",
    "allowBuilds for the Roku tooling",
  ]);
  assert.equal(
    readFileSync(join(listed, "pnpm-workspace.yaml"), "utf8"),
    '---\nnodeLinker: hoisted\ncatalog:\n  esbuild: ^0.25.0\noverrides:\n  "@roku-sdk/tooling": 2.19.1\nallowBuilds:\n  "@roku-sdk/tooling": true\n  esbuild: true\n  "@parcel/watcher": false\n',
  );
  const inside = addRokuToProject(join(monorepo, "apps/tv"), { packageSpecifier: "x" });
  assert.equal(inside.manager, "pnpm");
  assert.match(
    inside.notes.join("\n"),
    /inside the pnpm workspace at .*Set nodeLinker: hoisted there/,
  );
  assert.equal(existsSync(join(monorepo, "apps/tv/pnpm-workspace.yaml")), false);
  const npmApp = addRokuToProject(join(npmMonorepo, "apps/tv"), { packageSpecifier: "x" });
  assert.equal(npmApp.manager, "npm");
  assert.equal(existsSync(join(npmMonorepo, "apps/tv/pnpm-workspace.yaml")), false);
});

test("add scopes SDK fixes and leaves existing dependency policies alone", (t) => {
  const create = (files) => {
    const root = app({ ...reactNativeTemplate, ...files });
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return root;
  };
  const npm = create({});
  addRokuToProject(npm);
  const manifest = (root) => JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.equal(manifest(npm).overrides["@roku-sdk/dev-tools"].parse5, "8.1.1");
  const pnpm = create({ "package.json": { name: "test", packageManager: "pnpm@11.23.0" } });
  addRokuToProject(pnpm);
  const yaml = readFileSync(join(pnpm, "pnpm-workspace.yaml"), "utf8");
  assert.match(yaml, /babel-plugin-jsx-dom-expressions>parse5": 8\.1\.1/);
  assert.match(yaml, /nodeLinker: hoisted/);
  const overrides = { something: "1.0.0" };
  const custom = create({ "package.json": { name: "test", overrides } });
  assert.match(addRokuToProject(custom).notes.join(" "), /audit the installed lockfile/);
  assert.deepEqual(manifest(custom).overrides, overrides);
});
