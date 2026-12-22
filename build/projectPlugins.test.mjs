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

test("validate every selected plugin renderer peer before loading any plugin", (t) => {
  const root = app(t);
  for (const name of ["first", "incompatible"]) {
    const dir = resolve(root, "node_modules", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      resolve(dir, "package.json"),
      JSON.stringify({
        name,
        peerDependencies: { "react-native-roku": name === "first" ? "*" : "^0.90.0" },
        "react-native-roku": { buildPlugin: "./plugin.cjs" },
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
      /incompatible requires react-native-roku/,
    );
  }
});

test("companion build code needs both its own explicit selection and the exact trusted version", (t) => {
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
  const trustedLibraries = ["provider@1.0.0"];
  assert.deepEqual(projectPlugins(root, { buildPlugins: [], trustedLibraries }).plugins, []);
  assert.throws(() => projectPlugins(root, { buildPlugins }), /trustedLibraries/);
  assert.throws(
    () => projectPlugins(root, { buildPlugins, trustedLibraries: ["provider@1.1.0"] }),
    /trustedLibraries/,
  );
  assert.equal(projectPlugins(root, { buildPlugins, trustedLibraries }).provider.entry, "widget");
});
