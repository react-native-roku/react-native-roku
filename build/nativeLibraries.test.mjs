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

test("names bundled packages with Android or iOS code, their importer and a Roku alternative", (t) => {
  const root = fixture(t, {
    "node_modules/react-native-orientation-locker/package.json":
      '{"name":"react-native-orientation-locker"}',
    "node_modules/react-native-orientation-locker/android/build.gradle": "",
    "node_modules/react-native-orientation-locker/dist/index.js": "",
    "node_modules/@scope/codegen/package.json": '{"name":"@scope/codegen","codegenConfig":{}}',
    "node_modules/@scope/codegen/index.js": "",
    "node_modules/pods/package.json": '{"name":"pods"}',
    "node_modules/pods/pods.podspec": "",
    "node_modules/pods/index.js": "",
    "node_modules/plain/package.json": '{"name":"plain"}',
    "node_modules/plain/index.js": "",
    "node_modules/react-native-video/package.json": '{"name":"react-native-video"}',
    "node_modules/react-native-video/android/build.gradle": "",
    "node_modules/react-native-video/index.js": "",
  });
  const metafile = {
    inputs: {
      "src/App.tsx": {
        imports: [
          { path: "node_modules/plain/index.js" },
          { path: "node_modules/react-native-orientation-locker/dist/index.js" },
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
          "node_modules/react-native-orientation-locker/dist/index.js": { bytesInOutput: 10 },
          "node_modules/@scope/codegen/index.js": { bytesInOutput: 10 },
          // Left out by tree shaking, so it never runs.
          "node_modules/pods/index.js": { bytesInOutput: 0 },
          // An installed package without a declaration still needs review.
          "node_modules/react-native-video/index.js": { bytesInOutput: 10 },
        },
      },
    },
  };
  const found = findNativeLibraries(metafile, root);
  assert.deepEqual(found, [
    { name: "@scope/codegen" },
    {
      name: "react-native-orientation-locker",
      importer: "src/App.tsx",
      alternative: "nothing: a TV does not rotate",
    },
    { name: "react-native-video" },
  ]);
  assert.match(
    nativeLibraryWarning(found[1]),
    /^react-native-orientation-locker \(imported by src\/App\.tsx\) contains Android or iOS code, which Roku cannot load\. .*C03_NATIVE_COMPONENT.* On Roku use nothing: a TV does not rotate, for example in a \.roku\.tsx file/,
  );
  assert.match(
    nativeLibraryWarning(found[0]),
    /Give Roku its own version: map ".*" to a file in roku\.config\.json "modules"/,
  );
  assert.equal(hasNativeCode(resolve(root, "node_modules/pods")), true);
  assert.equal(hasNativeCode(resolve(root, "node_modules/plain")), false);
  assert.equal(hasNativeCode(resolve(root, "node_modules/missing")), false);
  assert.deepEqual(findNativeLibraries(undefined, root), []);
});

test("explains a bundler failure inside a native library and leaves other failures alone", (t) => {
  const root = fixture(t, {
    "node_modules/react-native-splash-screen/package.json": '{"name":"react-native-splash-screen"}',
    "node_modules/react-native-splash-screen/android/build.gradle": "",
    "node_modules/flow-lib/package.json": '{"name":"flow-lib"}',
  });
  const failure = (file) =>
    Object.assign(new Error(`Build failed with 1 error:\n${file}:8:36: ERROR: Expected "}"`), {
      errors: [{ text: 'Expected "}" but found "Props"', location: { file, line: 8, column: 36 } }],
    });
  const native = failure("node_modules/react-native-splash-screen/index.ios.js");
  const explained = explainNativeBuildFailure(native, root);
  assert.equal(explained.cause, native);
  assert.match(
    explained.message,
    /^The Roku build stopped inside a native library\.\nreact-native-splash-screen contains Android or iOS code, .*React Native's own bundler\. On Roku use nothing: Roku shows roku\.config\.json's background color while it starts, .*\n\nBuild failed with 1 error/,
  );
  assert.equal(
    explainNativeBuildFailure(failure("node_modules/flow-lib/index.js"), root),
    undefined,
  );
  assert.equal(explainNativeBuildFailure(failure("src/App.tsx"), root), undefined);
  assert.equal(explainNativeBuildFailure(new Error("other"), root), undefined);
});

test("migration: names the bounded native implementation in consumer-facing build diagnostics", () => {
  const message = nativeLibraryWarning({ name: "expo-av", importer: "src/Sound.tsx" });
  assert.match(message, /src\/Sound\.tsx/);
  assert.match(message, /ExponentAV plays Sound and Video/);
  assert.match(message, /Audio recording and input selection are unavailable/);
  assert.doesNotMatch(message, /modules do nothing/);
  const credentials = nativeLibraryWarning({
    name: "react-native-encrypted-storage",
    importer: "src/SignIn.tsx",
  });
  assert.match(credentials, /^react-native-encrypted-storage \(imported by src\/SignIn\.tsx\)/);
  assert.doesNotMatch(credentials, /encrypted Roku registry document/);
  assert.match(credentials, /native modules do nothing/);
  assert.match(credentials, /C03_NATIVE_COMPONENT/);
});
