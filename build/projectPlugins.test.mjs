import assert from "node:assert/strict";
import { realpathSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { projectPlugins } from "./projectPlugins.mjs";
import { sharedContextFromApp } from "./packageResolution.mjs";

function app(t) {
  const root = mkdtempSync(resolve(realpathSync(tmpdir()), "roku-plugins-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
test("build hooks require selection and stay within the selected package", (t) => {
  const root = app(t);
  const dir = resolve(root, "node_modules/routes");
  mkdirSync(dir, { recursive: true });
  const declare = (file) =>
    writeFileSync(
      resolve(dir, "package.json"),
      JSON.stringify({ "react-native-roku": { buildPlugin: file } }),
    );
  declare("./plugin.cjs");
  writeFileSync(
    resolve(dir, "plugin.cjs"),
    'exports.resolveLibrary=({specifier})=>specifier==="ui"?{path:__filename}:undefined',
  );
  assert.deepEqual(projectPlugins(root, { buildPlugins: [] }).resolveLibrary("ui"), {});
  const config = { buildPlugins: ["routes"] };
  const previous = process.env.ROKU_DEV_PASSWORD;
  try {
    process.env.ROKU_DEV_PASSWORD = "installer-marker";
    assert.throws(() => projectPlugins(root, config), /without ROKU_DEV_PASSWORD/);
  } finally {
    if (previous === undefined) delete process.env.ROKU_DEV_PASSWORD;
    else process.env.ROKU_DEV_PASSWORD = previous;
  }
  assert.equal(projectPlugins(root, config).resolveLibrary("ui").path, resolve(dir, "plugin.cjs"));
  declare("./../outside.cjs");
  assert.throws(() => projectPlugins(root, config), /inside the package/);
  assert.throws(() => projectPlugins(root, { buildPlugins: ["../routes"] }), /package names/);
  assert.throws(() => projectPlugins(root, { buildPlugins: ["missing"] }), /not installed/);
});
test("context sharing is opt-in and preserves differing versions", (t) => {
  const root = app(t),
    other = resolve(root, "other");
  for (const folder of [root, other])
    for (const name of ["ui", "different"]) {
      const dir = resolve(folder, "node_modules", name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        resolve(dir, "package.json"),
        JSON.stringify({
          version: name === "different" && folder === other ? "2" : "1",
          peerDependencies: { react: "*" },
        }),
      );
    }
  const { shared } = projectPlugins(root, {
    buildPlugins: [],
    sharedPackages: ["ui", "different"],
  });
  assert.equal(sharedContextFromApp("ui", other, root, new Set()), false);
  assert.equal(sharedContextFromApp("ui", other, root, shared), true);
  assert.equal(sharedContextFromApp("different", other, root, shared), false);
});

test("validate every selected plugin binding level before loading any plugin", (t) => {
  const root = app(t);
  for (const name of ["first", "incompatible"]) {
    const dir = resolve(root, "node_modules", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      resolve(dir, "package.json"),
      JSON.stringify({
        name,
        "react-native-roku": { binding: name === "first" ? 1 : 2, buildPlugin: "./plugin.cjs" },
      }),
    );
    writeFileSync(resolve(dir, "plugin.cjs"), 'throw Error("plugin executed before validation")');
  }
  for (const field of ["devDependencies", "dependencies"]) {
    writeFileSync(
      resolve(root, "package.json"),
      JSON.stringify({ [field]: { first: "*", incompatible: "*" } }),
    );
    assert.throws(
      () => projectPlugins(root, { buildPlugins: ["first", "incompatible"] }),
      /incompatible declares unsupported Roku binding level 2/,
    );
  }
});

test("companion build code needs explicit selection by its own name", (t) => {
  const root = app(t);
  const dir = resolve(root, "node_modules/provider");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    resolve(dir, "package.json"),
    JSON.stringify({
      name: "provider",
      version: "1.0.0",
      "react-native-roku": {
        libraries: { widget: { entry: "./index.ts" } },
        buildPlugin: "./plugin.cjs",
      },
    }),
  );
  writeFileSync(resolve(dir, "plugin.cjs"), "exports.entry='widget'");
  const buildPlugins = ["provider"];
  const trustedLibraries = ["provider"];
  assert.deepEqual(projectPlugins(root, { buildPlugins: [], trustedLibraries }).plugins, []);
  assert.equal(projectPlugins(root, { buildPlugins }).provider.entry, "widget");
});

test("file-based routes use the selected build plugin and respect an explicit component entry", async (t) => {
  const { readRokuConfig } = await import("./project.mjs");
  const root = app(t),
    dir = resolve(root, "node_modules/routes");
  mkdirSync(dir, { recursive: true });
  mkdirSync(resolve(root, "app"));
  writeFileSync(
    resolve(dir, "package.json"),
    JSON.stringify({
      name: "routes",
      "react-native-roku": { binding: 1, buildPlugin: "./plugin.cjs" },
    }),
  );
  writeFileSync(
    resolve(dir, "plugin.cjs"),
    'exports.entry="routes/entry"; exports.findRoutesDirectory = root => require("node:path").join(root,"app")',
  );
  const configure = (fields) =>
    writeFileSync(resolve(root, "roku.config.json"), JSON.stringify({ name: "Routes", ...fields }));
  configure({});
  assert.throws(() => readRokuConfig(root), /buildPlugins/);
  configure({ buildPlugins: ["routes"] });
  const routed = readRokuConfig(root);
  assert.equal(routed.entry, "routes/entry");
  assert.equal(routed.routes, resolve(root, "app"));
  writeFileSync(resolve(root, "Home.tsx"), "export default () => null");
  configure({ buildPlugins: ["routes"], entry: "Home.tsx" });
  assert.equal(readRokuConfig(root).entry, "Home.tsx");
});
