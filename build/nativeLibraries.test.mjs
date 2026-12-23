import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import {
  explainNativeBuildFailure,
  findNativeLibraries,
  hasNativeCode,
  nativeLibraryWarning,
} from "./nativeLibraries.mjs";

function fixture(t, files) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-native-libraries-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(resolve(root, path)), { recursive: true });
    writeFileSync(resolve(root, path), contents);
  }
  return root;
}

test("names bundled packages with Android or iOS code, and their importer", (t) => {
  const root = fixture(t, {
    "node_modules/native-axis/package.json": '{"name":"native-axis"}',
    "node_modules/native-axis/android/build.gradle": "",
    "node_modules/native-axis/dist/index.js": "",
    "node_modules/@scope/codegen/package.json": '{"name":"@scope/codegen","codegenConfig":{}}',
    "node_modules/@scope/codegen/index.js": "",
    "node_modules/pods/package.json": '{"name":"pods"}',
    "node_modules/pods/pods.podspec": "",
    "node_modules/pods/index.js": "",
    "node_modules/plain/package.json": '{"name":"plain"}',
    "node_modules/plain/index.js": "",
    "node_modules/unbound/package.json": '{"name":"unbound"}',
    "node_modules/unbound/android/build.gradle": "",
    "node_modules/unbound/index.js": "",
  });
  const metafile = {
    inputs: {
      "src/App.tsx": {
        imports: [
          { path: "node_modules/plain/index.js" },
          { path: "node_modules/native-axis/dist/index.js" },
        ],
      },
      "node_modules/plain/index.js": {
        imports: [{ path: "node_modules/@scope/codegen/index.js" }],
      },
    },
    outputs: {
      "application.mjs": {
        inputs: {
          "src/App.tsx": { bytesInOutput: 40 },
          "node_modules/plain/index.js": { bytesInOutput: 10 },
          "node_modules/native-axis/dist/index.js": { bytesInOutput: 10 },
          "node_modules/@scope/codegen/index.js": { bytesInOutput: 10 },
          // Left out by tree shaking, so it never runs.
          "node_modules/pods/index.js": { bytesInOutput: 0 },
          // An installed package without a declaration still needs review.
          "node_modules/unbound/index.js": { bytesInOutput: 10 },
        },
      },
    },
  };
  const found = findNativeLibraries(metafile, root);
  assert.deepEqual(found, [
    { name: "@scope/codegen" },
    {
      name: "native-axis",
      importer: "src/App.tsx",
    },
    { name: "unbound" },
  ]);
  assert.match(
    nativeLibraryWarning(found[1]),
    /^native-axis \(imported by src\/App\.tsx\).*docs\/library-support\.md/,
  );
  assert.match(nativeLibraryWarning(found[0]), /^@scope\/codegen .*docs\/library-support\.md/);
  assert.equal(hasNativeCode(resolve(root, "node_modules/pods")), true);
  assert.equal(hasNativeCode(resolve(root, "node_modules/plain")), false);
  assert.equal(hasNativeCode(resolve(root, "node_modules/missing")), false);
  assert.deepEqual(findNativeLibraries(undefined, root), []);
});

test("explains a bundler failure inside a native library and leaves other failures alone", (t) => {
  const root = fixture(t, {
    "node_modules/native-startup/package.json": '{"name":"native-startup"}',
    "node_modules/native-startup/android/build.gradle": "",
    "node_modules/flow-lib/package.json": '{"name":"flow-lib"}',
  });
  const failure = (file) =>
    Object.assign(new Error(`Build failed with 1 error:\n${file}:8:36: ERROR: Expected "}"`), {
      errors: [{ text: 'Expected "}" but found "Props"', location: { file, line: 8, column: 36 } }],
    });
  const native = failure("node_modules/native-startup/index.ios.js");
  const explained = explainNativeBuildFailure(native, root);
  assert.equal(explained.cause, native);
  assert.match(
    explained.message,
    /^The Roku build stopped inside a native library\.\nnative-startup .*docs\/library-support\.md.*\n\nBuild failed with 1 error/,
  );
  assert.equal(
    explainNativeBuildFailure(failure("node_modules/flow-lib/index.js"), root),
    undefined,
  );
  assert.equal(explainNativeBuildFailure(failure("src/App.tsx"), root), undefined);
  assert.equal(explainNativeBuildFailure(new Error("other"), root), undefined);
});
