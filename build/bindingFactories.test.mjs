import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { useState } from "react";
import { loadBinding } from "react-native-roku/testing/binding";

function library(t, manifest) {
  const root = mkdtempSync(resolve(tmpdir(), "binding-factories-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(
    resolve(root, "package.json"),
    JSON.stringify({ name: "sample", version: "1.0.0", ...manifest }),
  );
  return root;
}

test("a declared absence has no factory and does not hide real modules", (t) => {
  const root = library(t, {
    "react-native-roku": { nativeModules: { Optional: null, Example: "./module.js" } },
  });
  writeFileSync(resolve(root, "module.js"), "export default () => 42;");
  const { modules } = loadBinding(root);
  assert.deepEqual(Object.keys(modules), ["Example"]);
  assert.equal(modules.Example(), 42);
});

test("testing one package does not execute a dependency's native factories", (t) => {
  const root = library(t, {
    dependencies: { other: "1" },
    "react-native-roku": { nativeComponents: { Button: "./button.js" } },
  });
  writeFileSync(resolve(root, "button.js"), "export default () => () => null;");
  const other = resolve(root, "node_modules/other");
  mkdirSync(other, { recursive: true });
  writeFileSync(
    resolve(other, "package.json"),
    JSON.stringify({
      name: "other",
      version: "1.0.0",
      "react-native-roku": { nativeModules: { Other: "./module.js" } },
    }),
  );
  writeFileSync(
    resolve(other, "module.js"),
    'throw Error("unexpected import"); export default () => 0;',
  );
  const { components, modules } = loadBinding(root);
  assert.deepEqual(Object.keys(components), ["Button"]);
  assert.deepEqual(Object.keys(modules), []);
});

test("components use the same React hooks as the test renderer", (t) => {
  const root = library(t, {
    "react-native-roku": { nativeComponents: { Hook: "./hook.js" } },
  });
  writeFileSync(
    resolve(root, "hook.js"),
    'import { useState } from "react"; export default () => useState;',
  );
  assert.equal(loadBinding(root).components.Hook(), useState);
});
