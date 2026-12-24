import test from "node:test";
import bindingImports from "./bindingImports.json" with { type: "json" };
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { packageRoot } from "./index.mjs";
import { declarationTarget, inspectPublicApi, stabilityClasses } from "./release.mjs";

const catalog = () =>
  JSON.parse(readFileSync(resolve(packageRoot, "compatibility/public-api.json"))).exports;

function fixture(edit) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-public-api-"));
  for (const path of ["package.json", "compatibility", "config", "docs"])
    cpSync(resolve(packageRoot, path), resolve(root, path), { recursive: true });
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json")));
  const api = JSON.parse(readFileSync(resolve(root, "compatibility/public-api.json")));
  edit({ manifest, api });
  writeFileSync(resolve(root, "package.json"), JSON.stringify(manifest));
  writeFileSync(resolve(root, "compatibility/public-api.json"), JSON.stringify(api));
  try {
    return inspectPublicApi(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("every package export has exactly one documented stability class", () => {
  const result = inspectPublicApi(packageRoot);
  assert.deepEqual(result.failures, []);
  assert.equal(
    Object.values(result.stability).reduce((sum, count) => sum + count, 0),
    Object.keys(JSON.parse(readFileSync(resolve(packageRoot, "package.json"))).exports).length,
  );
});

test("the stable set changes only by an explicit review", () => {
  const stable = Object.entries(catalog())
    .filter(([, entry]) => entry.stability === "stable")
    .map(([name]) => name)
    .sort();
  assert.deepEqual(stable, [
    ".",
    "./app-registry",
    "./application",
    "./build/esbuild",
    "./drawing",
    "./host",
    "./image",
    "./metro",
    "./motion",
    "./native",
    "./package.json",
    "./preview",
    "./primitives",
    "./react-native",
    "./scene",
    "./sdk-host",
    "./system",
    "./testing",
    "./testing/binding",
    "./testing/node",
    "./tsconfig",
  ]);
});

test("the stability document lists each export under its class", () => {
  const document = readFileSync(resolve(packageRoot, "docs/api-stability.md"), "utf8");
  const list = document.slice(document.indexOf("## Export list"));
  const sections = Object.fromEntries(
    stabilityClasses.map((name, index) => {
      const heading = `### ${name[0].toUpperCase()}${name.slice(1)}`;
      const start = list.indexOf(heading);
      assert.ok(start >= 0, heading);
      const next = stabilityClasses[index + 1];
      const end = next ? list.indexOf(`### ${next[0].toUpperCase()}${next.slice(1)}`) : undefined;
      return [name, list.slice(start, end)];
    }),
  );
  const listed = (section) =>
    [...section.matchAll(/`(\.[^`\s]*)`/g)].map((match) => match[1]).sort();
  for (const name of stabilityClasses)
    assert.deepEqual(
      listed(sections[name]),
      Object.entries(catalog())
        .filter(([, entry]) => entry.stability === name)
        .map(([exportName]) => exportName)
        .sort(),
      `${name} exports in docs/api-stability.md`,
    );
});

test("unclassified, missing and undocumented exports fail the package check", () => {
  assert.ok(
    fixture(({ manifest }) => {
      manifest.exports["./unreviewed"] = "./src/unknown.ts";
    }).failures.includes("Classify public export ./unreviewed"),
  );
  assert.ok(
    fixture(({ api }) => {
      api.exports["./removed"] = { ...api.exports["./testing"] };
    }).failures.includes("Remove the classification of missing export ./removed"),
  );
  assert.ok(
    fixture(({ api }) => {
      api.exports["./testing"].stability = "beta";
    }).failures.some((value) => value.startsWith("Classify public export ./testing as")),
  );
  assert.ok(
    fixture(({ api }) => {
      delete api.exports["./metro"].summary;
    }).failures.includes("Document public export ./metro"),
  );
  assert.ok(
    fixture(({ api }) => {
      api.exports["./metro"].contract = "docs/missing.md";
    }).failures.includes("Document public export ./metro"),
  );
  assert.ok(
    fixture(({ api }) => {
      api.schema = "react-native-roku-public-api/v1";
    }).failures.some((value) => value.includes("v2")),
  );
});

test("TypeScript exports resolve generated declarations before their source", () => {
  assert.equal(
    declarationTarget("./src/react-native/index.ts"),
    "./dist/types/react-native/index.d.ts",
  );
  assert.equal(
    declarationTarget("./src/react-native/modal.tsx"),
    "./dist/types/react-native/modal.d.ts",
  );
  assert.equal(declarationTarget("./build/metro.cjs"), null);
  assert.ok(
    fixture(({ manifest }) => {
      manifest.exports["./media"] = manifest.exports["./media"].default;
    }).failures.some((value) => value.startsWith("Export ./media must list")),
  );
  assert.ok(
    fixture(({ manifest }) => {
      manifest.exports["./media"].types = "./src/media/index.ts";
    }).failures.some((value) => value.startsWith("Export ./media must map types")),
  );
  assert.ok(
    fixture(({ manifest }) => {
      const { types, ...rest } = manifest.exports["./media"];
      manifest.exports["./media"] = { ...rest, types };
    }).failures.some((value) => value.startsWith("Export ./media must map types")),
  );
});

test("binding level 1 only admits documented stable renderer entries", () => {
  const entries = catalog();
  const page = readFileSync(resolve(packageRoot, "docs/library-support.md"), "utf8");
  const section = page.split("## Binding imports")[1].split("\n## ")[0];
  const listed = [...section.matchAll(/`(react-native-roku\/[^\s`]+)`/g)].map((match) => match[1]);
  assert.deepEqual(listed.sort(), bindingImports);
  for (const name of bindingImports)
    assert.equal(entries[name.replace("react-native-roku", ".")]?.stability, "stable", name);
});
