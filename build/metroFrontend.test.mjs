import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { checkMetroPackage } from "./environment.mjs";
import { buildRokuMetroModules } from "./frontend.mjs";

test("optional Metro builds explain missing tools before creating generated output", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "rnr-metro-missing-"));
  try {
    writeFileSync(resolve(root, "package.json"), "{}");
    await assert.rejects(
      buildRokuMetroModules({ root, entry: "App.tsx", outfile: "dist/app.mjs" }),
      /Install the optional Metro tool cohort/,
    );
    assert.deepEqual(readdirSync(root), ["package.json"]);
    await assert.rejects(
      buildRokuMetroModules({ root, entry: "App.tsx", outfile: "dist/app.mjs", profile: "typo" }),
      /profile production or development/,
    );
    await assert.rejects(buildRokuMetroModules({ root }), /entry and outfile/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Roku Metro builds load modules on first use unless the app turns that off", async () => {
  const { rokuTransformOptions } = await import("./metroFrontend.mjs");
  const observed = [];
  const run = (getTransformOptions) =>
    rokuTransformOptions(getTransformOptions, (value) => observed.push(value))([], {});
  // Unset (React Native's own default config sets it; a bare config may not).
  assert.deepEqual(await run(undefined), { transform: { inlineRequires: true } });
  assert.deepEqual(await run(async () => ({ transform: { experimentalImportSupport: true } })), {
    transform: { experimentalImportSupport: true, inlineRequires: true },
  });
  // An explicit choice wins, and the build reports `false` (Expo's default).
  assert.deepEqual(
    await run(async () => ({ preloadedModules: false, transform: { inlineRequires: false } })),
    { preloadedModules: false, transform: { inlineRequires: false } },
  );
  const blockList = { blockList: { "/app/polyfills.js": true } };
  assert.deepEqual(
    (await run(async () => ({ transform: { inlineRequires: blockList } }))).transform,
    {
      inlineRequires: blockList,
    },
  );
  assert.deepEqual(observed, [true, true, false, blockList]);
});

test("Metro accepts only the reviewed React Native package and version pairs", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "rnr-metro-source-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = resolve(root, "node_modules/react-native");
  mkdirSync(directory, { recursive: true });
  function check(name, version) {
    writeFileSync(resolve(directory, "package.json"), JSON.stringify({ name, version }));
    checkMetroPackage(root, "react-native");
  }
  check("react-native", "0.88.1");
  check("react-native-tvos", "0.88.1-0");
  assert.throws(() => check("react-native", "0.88.1-0"), /Review the Metro/);
  assert.throws(() => check("react-native-tvos", "0.88.1"), /Review the Metro/);
  assert.throws(() => check("react-native", "0.88.2"), /Review the Metro/);
  assert.throws(() => check("another-package", "0.88.1-0"), /Review the Metro/);
});
