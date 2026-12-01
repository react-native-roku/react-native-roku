import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { acceptsVersion, toolchain } from "./environment.mjs";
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

test("peers use ranges anchored at the tested cohort and runtime types stay dev-only", () => {
  const { dependencies, devDependencies, peerDependencies, peerDependenciesMeta } = manifest();
  assert.deepEqual(peerDependencies, {
    esbuild: `^${toolchain.packages.esbuild}`,
    react: `~${toolchain.packages.react}`,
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
      value.dependencies["react-reconciler"] = "0.34.0";
    }).some((failure) => failure.includes("cohort")),
  );
});
