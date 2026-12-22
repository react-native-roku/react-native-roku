import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";
import { compatibility, discoverAdapterSurface } from "./compatibility.mjs";
import { packageRoot } from "./index.mjs";
import { libraryNativeModules } from "./libraryNativeModules.mjs";
import { rokuPlugin } from "./esbuild.mjs";

const upstream = JSON.parse(
  readFileSync(new URL("../compatibility/upstream-exports.test.json", import.meta.url)),
);

test("migration: every pinned upstream value can be imported from its Roku adapter", () => {
  assert.deepEqual(Object.keys(upstream).sort(), Object.keys(compatibility.modules).sort());
  const actual = discoverAdapterSurface(packageRoot);
  const missing = [];
  for (const [name, { version, declarations, values, note }] of Object.entries(upstream)) {
    assert.equal(
      version,
      compatibility.modules[name].version,
      `Review the new declarations for ${name}`,
    );
    assert.ok(declarations || note, `Record the type entry for ${name}`);
    assert.deepEqual(values, [...new Set(values)].sort());
    for (const value of values)
      if (!Object.hasOwn(actual[name], value)) missing.push(`${name}.${value}`);
  }
  assert.deepEqual(missing, [], `Provide fallbacks for ${missing.length} upstream value exports`);
});

test("migration: esbuild resolves every reviewed adapter value by its upstream name", async () => {
  let reference = 0;
  const contents = Object.entries(upstream)
    .filter(([, module]) => module.values.length)
    .map(([name, { values }]) => {
      const imports = values.map((value) => `${value} as exported${reference++}`);
      return `import { ${imports.join(", ")} } from ${JSON.stringify(name)};`;
    })
    .join("\n");
  await build({
    stdin: { contents, resolveDir: packageRoot },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    logLevel: "silent",
    plugins: [
      rokuPlugin({
        root: packageRoot,
        library: { ...libraryNativeModules(packageRoot), legacyAdapters: true },
      }),
    ],
  });
});
