import test from "node:test";
import assert from "node:assert/strict";
import {
  supportedNode,
  toolchain,
  installedPackage,
  projectPackageManager,
  rokuBuildProfile,
  newerNode,
} from "./environment.mjs";
import { buildSync } from "esbuild";
import { runInNewContext } from "node:vm";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
test("profiles compile real React and environment branches without ambient process globals", () => {
  for (const name of ["production", "development"]) {
    const profile = rokuBuildProfile(name);
    const result = buildSync({
      stdin: {
        contents:
          'import {createElement} from "react"; export const environment=process.env.NODE_ENV; export const label=__DEV__?"development":"production"; export const element=createElement("label",null,label);',
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      format: "cjs",
      platform: "neutral",
      define: profile.defines,
      metafile: true,
    });
    const module = { exports: {} };
    runInNewContext(result.outputFiles[0].text, { module, exports: module.exports });
    assert.equal(module.exports.environment, name);
    assert.equal(module.exports.label, name);
    assert.equal(module.exports.element.props.children, name);
    const bytes = (suffix) =>
      Object.values(result.metafile.outputs)
        .flatMap((output) => Object.entries(output.inputs))
        .filter(([path]) => path.endsWith(suffix))
        .reduce((sum, [, value]) => sum + value.bytesInOutput, 0);
    assert.ok(bytes("react." + name + ".js") > 0);
    assert.equal(bytes("react." + (profile.development ? "production" : "development") + ".js"), 0);
    assert.ok(Object.isFrozen(profile) && Object.isFrozen(profile.defines));
  }
  assert.equal(rokuBuildProfile().name, "production");
  for (const name of ["", "constructor", "release", true, null])
    assert.throws(() => rokuBuildProfile(name), /Choose Roku profile/);
});
test("doctor reads version metadata for packages exposing only SDK subpaths", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-metadata-"));
  try {
    writeFileSync(resolve(root, "package.json"), "{}");
    mkdirSync(resolve(root, "node_modules/subpath-only"), { recursive: true });
    writeFileSync(
      resolve(root, "node_modules/subpath-only/package.json"),
      JSON.stringify({
        name: "subpath-only",
        version: "1.2.3",
        exports: { "./thing": "./thing.js" },
      }),
    );
    assert.equal(installedPackage(root, "subpath-only").version, "1.2.3");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("a package that is not installed gets a plain install hint, not Node's require stack", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-missing-package-"));
  try {
    writeFileSync(resolve(root, "package.json"), "{}");
    assert.throws(
      () => installedPackage(root, "definitely-not-installed-package"),
      (error) =>
        /definitely-not-installed-package is not installed here; run pnpm install/.test(
          error.message,
        ) && !/Require stack/.test(error.message),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("supported toolchain rejects older/new-major Node and manifests use one floor", () => {
  for (const version of ["24.18.0", "24.3.0", "23.99.0", "25.0.0", "24.18.1-rc.1"])
    assert.equal(supportedNode(version), false, version);
  for (const version of ["24.18.1", "24.19.0", "24.18.2"])
    assert.equal(supportedNode(version), true, version);
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
  // Newer Node majors install and run with a warning; the Roku SDK needs Node 24 or later.
  assert.equal(manifest.engines.node, `>=${toolchain.node.minimum}`);
  // Apps use npm, Yarn, pnpm or Bun; only this repository pins pnpm.
  assert.equal(manifest.engines.pnpm, undefined);
  assert.equal(
    readFileSync(new URL("../.node-version", import.meta.url), "utf8").trim(),
    toolchain.node.minimum,
  );
});

test("doctor reads the project's own package manager from its manifest or lockfile", () => {
  const root = mkdtempSync(join(tmpdir(), "roku-package-manager-"));
  try {
    assert.equal(projectPackageManager(root), "pnpm");
    writeFileSync(join(root, "package-lock.json"), "{}");
    assert.equal(projectPackageManager(root), "npm");
    writeFileSync(join(root, "yarn.lock"), "");
    assert.equal(projectPackageManager(root), "yarn");
    writeFileSync(join(root, "package.json"), JSON.stringify({ packageManager: "bun@1.3.0" }));
    assert.equal(projectPackageManager(root), "bun");
    writeFileSync(join(root, "package.json"), JSON.stringify({ packageManager: "npm@11.6.0" }));
    assert.equal(projectPackageManager(root), "npm");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a newer Node major runs with a warning instead of a refusal", () => {
  assert.equal(newerNode("26.1.0"), true);
  assert.equal(newerNode("25.0.0"), true);
  assert.equal(newerNode("24.18.1"), false);
  assert.equal(newerNode("22.12.0"), false);
});

test("an SDK package in a workspace root's node_modules is reachable from the app", () => {
  const root = mkdtempSync(join(tmpdir(), "roku-hoisted-"));
  try {
    mkdirSync(join(root, "node_modules/@roku-sdk/interfaces"), { recursive: true });
    writeFileSync(
      join(root, "node_modules/@roku-sdk/interfaces/package.json"),
      JSON.stringify({ name: "@roku-sdk/interfaces", version: "2.19.1" }),
    );
    mkdirSync(join(root, "apps/tv"), { recursive: true });
    writeFileSync(join(root, "apps/tv/package.json"), "{}");
    assert.equal(installedPackage(join(root, "apps/tv"), "@roku-sdk/interfaces").version, "2.19.1");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
