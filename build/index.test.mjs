import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  adapterModules,
  resolveAdapter,
  prepareNativeComponents,
  runtimeInputs,
} from "./index.mjs";
test("the platform resolves React Native alone", () => {
  assert.deepEqual(Object.keys(adapterModules), ["react-native"]);
  assert.ok(resolveAdapter("react-native"));
  assert.equal(resolveAdapter("fixture-ui"), null);
});
test("native package assets use one registration manifest and generate consumer imports", (t) => {
  const directory = mkdtempSync(resolve(tmpdir(), "roku-native-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const result = prepareNativeComponents(directory, { testChannelStore: true });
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
