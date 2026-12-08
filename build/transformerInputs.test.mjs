import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { importClosure, transformerInputs } from "./transformerInputs.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const write = (path, text) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};

function fakePackage(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "rnr-transformer-inputs-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(
    join(root, "build/metroTransformer.cjs"),
    'const { a } = require("./a.mjs");\nrequire("./lazy.cjs");',
  );
  write(
    join(root, "build/a.mjs"),
    'import { b } from "./nested/b.mjs";\nexport const a = () => import("./c.mjs");',
  );
  write(join(root, "build/nested/b.mjs"), 'export * from "../d.mjs";');
  for (const name of ["c", "d"])
    write(join(root, `build/${name}.mjs`), `export const ${name} = 1;`);
  write(join(root, "build/lazy.cjs"), "module.exports = 1;");
  write(join(root, "build/unrelated.mjs"), "export const unrelated = 1;");
  write(join(root, "src/runtime.ts"), "export const runtime = 1;");
  write(join(root, "config/toolchain.json"), '{"node":24}');
  write(join(root, "compatibility/registry.json"), "{}");
  write(join(root, "native/manifest.json"), "{}");
  write(join(root, "native/components/Thing.brs"), "sub main()\nend sub");
  write(join(root, "package.json"), '{"version":"1.0.0"}');
  return root;
}
const digest = (root) => JSON.stringify(transformerInputs(root));

test("the closure follows static, dynamic and nested relative imports", (t) => {
  const root = fakePackage(t);
  assert.deepEqual(
    importClosure(join(root, "build/metroTransformer.cjs")).map((file) => relative(root, file)),
    [
      "build/a.mjs",
      "build/c.mjs",
      "build/d.mjs",
      "build/lazy.cjs",
      "build/metroTransformer.cjs",
      "build/nested/b.mjs",
    ],
  );
});

test("transformer inputs change with the code and data the transformer reads, and with nothing else", (t) => {
  const root = fakePackage(t);
  const base = digest(root);
  assert.equal(base, digest(root), "stable");
  // Inputs: any module the transformer can load, its configuration data and the manifest.
  for (const [path, text] of [
    ["build/metroTransformer.cjs", 'require("./a.mjs");\nrequire("./lazy.cjs"); // edited'],
    ["build/nested/b.mjs", 'export * from "../d.mjs"; // edited'],
    ["build/lazy.cjs", "module.exports = 2;"],
    ["config/toolchain.json", '{"node":25}'],
    ["compatibility/registry.json", '{"modules":{}}'],
    ["native/manifest.json", '{"a":"b"}'],
    ["package.json", '{"version":"1.0.1"}'],
  ]) {
    const before = digest(root);
    write(join(root, path), text);
    assert.notEqual(digest(root), before, `${path} is an input`);
  }
  // Not inputs: the package's other sources, unrelated build files, native components and tests.
  const settled = digest(root);
  for (const [path, text] of [
    ["src/runtime.ts", "export const runtime = 2;"],
    ["build/unrelated.mjs", "export const unrelated = 2;"],
    ["native/components/Thing.brs", "sub main()\nprint 1\nend sub"],
    ["build/a.test.mjs", "// a test"],
    ["compatibility/notes.md", "# notes"],
  ]) {
    write(join(root, path), text);
    assert.equal(digest(root), settled, `${path} is not an input`);
  }
});

test("the real transformer's closure covers every package module it loads", () => {
  const loaded = spawnSync(
    process.execPath,
    [
      "-e",
      `require(${JSON.stringify(resolve(packageRoot, "build/metroTransformer.cjs"))});
       console.log(JSON.stringify(Object.keys(require.cache).filter((file) => file.startsWith(${JSON.stringify(packageRoot)}) && !file.includes("node_modules"))))`,
    ],
    { encoding: "utf8" },
  );
  assert.equal(loaded.status, 0, loaded.stderr);
  const closure = new Set(importClosure(resolve(packageRoot, "build/metroTransformer.cjs")));
  const loadedFiles = JSON.parse(loaded.stdout);
  assert.ok(loadedFiles.length >= 5);
  for (const file of loadedFiles)
    assert.ok(closure.has(file), `${relative(packageRoot, file)} is loaded but not in the closure`);
  const paths = transformerInputs().map(({ path }) => path);
  assert.ok(paths.includes("build/metroTransformer.cjs") && paths.includes("package.json"));
  assert.ok(
    !paths.some((path) => path.startsWith("src/") || path.startsWith("examples/")),
    "package sources stay out",
  );
});
