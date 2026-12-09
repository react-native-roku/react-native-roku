import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { acceptsVersion, appReactSelection, toolchain } from "./environment.mjs";
import { packageRoot } from "./index.mjs";
import { inspectPublicApi } from "./release.mjs";

const manifest = () => JSON.parse(readFileSync(resolve(packageRoot, "package.json")));

test("reviewed ranges accept compatible versions only", () => {
  const cases = [
    ["~19.2.8", "19.2.8", true],
    ["~19.2.8", "19.2.12", true],
    ["~19.2.8", "19.3.0", false],
    ["~19.2.8", "19.2.7", false],
    ["~19.2.8", "19.2.9-canary.1", false],
    ["^0.28.1", "0.28.9", true],
    ["^0.28.1", "0.29.0", false],
    ["^0.28.1", "0.28.0", false],
    ["^19.2.8", "19.4.0", true],
    ["^19.2.8", "20.0.0", false],
    ["^0.0.3", "0.0.4", false],
    ["0.33.0", "0.33.0", true],
    ["0.33.0", "0.33.1", false],
  ];
  for (const [range, version, expected] of cases)
    assert.equal(acceptsVersion(range, version), expected, `${range} ${version}`);
});

test("peers accept the React minor and compatible esbuild patches and runtime types stay dev-only", () => {
  const { dependencies, devDependencies, peerDependencies, peerDependenciesMeta } = manifest();
  assert.deepEqual(peerDependencies, {
    esbuild: `^${toolchain.packages.esbuild}`,
    react: "~19.3.0",
  });
  assert.equal(peerDependenciesMeta.esbuild.optional, true);
  assert.equal(devDependencies.react, toolchain.packages.react);
  assert.equal(dependencies["rnr-renderer-react"], `npm:react@${toolchain.packages.react}`);
  assert.equal(devDependencies.esbuild, toolchain.packages.esbuild);
  assert.equal(dependencies["@types/react-reconciler"], undefined);
  assert.ok(devDependencies["@types/react-reconciler"]);
  // Build helpers parse source with TypeScript while consumers build.
  assert.equal(dependencies.typescript, "npm:@typescript/typescript6@6.0.2");
});

test("cohort checks reject unanchored peers and untested development versions", () => {
  const check = (edit) => {
    const root = mkdtempSync(resolve(tmpdir(), "roku-cohort-"));
    try {
      for (const path of ["package.json", "compatibility", "config", "docs"])
        cpSync(resolve(packageRoot, path), resolve(root, path), { recursive: true });
      const value = manifest();
      edit(value);
      writeFileSync(resolve(root, "package.json"), JSON.stringify(value));
      return inspectPublicApi(root).failures;
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };
  assert.deepEqual(
    check(() => {}),
    [],
  );
  assert.ok(
    check((value) => {
      value.peerDependencies.react = ">=19";
    }).some((failure) => failure.startsWith("Anchor peer range react")),
  );
  assert.ok(
    check((value) => {
      value.peerDependencies.react = "~19.2.7";
    }).some((failure) => failure.startsWith("Anchor peer range react")),
  );
  assert.ok(
    check((value) => {
      value.devDependencies.react = "19.2.9";
    }).some((failure) => failure.includes("react")),
  );
  assert.ok(
    check((value) => {
      value.dependencies["react-reconciler"] = "0.34.1";
    }).some((failure) => failure.includes("cohort")),
  );
});

test("React selection keeps compatible patches and honors both explicit overrides", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-react-version-"));
  try {
    assert.deepEqual(appReactSelection(root), { bundled: false, warning: null });
    const directory = resolve(root, "node_modules/react");
    mkdirSync(directory, { recursive: true });
    const set = (version) =>
      writeFileSync(resolve(directory, "package.json"), JSON.stringify({ name: "react", version }));
    set("19.3.0");
    assert.deepEqual(appReactSelection(root), { bundled: false, warning: null });
    set("19.2.3");
    assert.deepEqual(appReactSelection(root), {
      bundled: true,
      warning:
        "This app uses React 19.2.3, so the Roku build will use the renderer's React 19.3.0.",
    });
    const optedOut = appReactSelection(root, false);
    assert.equal(optedOut.bundled, false);
    assert.match(optedOut.warning, /React 19\.2\.3.*React 19\.3\.0.*rendererReact.*rn-0\.86/);
    set("19.3.1");
    assert.deepEqual(appReactSelection(root), { bundled: false, warning: null });
    set("19.2.12");
    assert.equal(appReactSelection(root).bundled, true);
    assert.deepEqual(appReactSelection(root, true), { bundled: true, warning: null });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
