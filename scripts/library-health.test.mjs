import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { formatHealth, libraryHealth } from "./library-health.mjs";

/** A temporary packages folder. `files` are paths inside it. */
function packages(t, files) {
  const root = mkdtempSync(resolve(tmpdir(), "rnr-library-health-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, contents] of Object.entries(files)) {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, typeof contents === "string" ? contents : JSON.stringify(contents));
  }
  return root;
}
const coverage = (tables) =>
  Object.entries(tables)
    .map(([name, statuses]) => {
      const entries = statuses.map((status, index) => `m${index}: { status: "${status}" }`);
      return `export const ${name} = { ${entries.join(", ")} };`;
    })
    .join("\n") + "\nexport const count = () => 0;\nexport const notATable = { a: 1 };\n";

test("counts every table of a coverage file, for one library and for a family", async (t) => {
  const root = packages(t, {
    "one/package.json": {
      name: "companion-one",
      version: "0.1.0",
      type: "module",
      peerDependencies: { "@scope/lib-one": "^2.0.0" },
      "react-native-roku": {
        for: "@scope/lib-one",
        nativeModules: { One: "./roku/One.ts", Probed: null },
        nativeComponents: { OneView: "./roku/OneView.tsx" },
      },
    },
    "one/roku/coverage.ts": coverage({ methods: ["works", "works", "partial"] }),
    "family/package.json": {
      name: "companion-family",
      version: "0.2.0",
      type: "module",
      peerDependencies: { "lib-a": "~1.0.0", "lib-b": "~1.0.0", "lib-c": "~1.0.0" },
      "react-native-roku": {
        libraries: {
          "lib-a": {
            nativeModules: { A: "./roku/lib-a/A.ts" },
            setup: "./roku/lib-a/setup.ts",
            files: { "build/X": "./roku/lib-a/X.ts", "build/Y": "./roku/lib-a/Y.ts" },
          },
          "lib-b": { nativeModules: { B: null } },
        },
      },
    },
    "family/roku/lib-a/coverage.ts": coverage({
      props: ["works", "not-on-roku"],
      events: ["partial"],
    }),
    // lib-b has no coverage file; lib-c has one and no section (nothing to supply).
    "family/roku/lib-c/coverage.ts": coverage({ calls: ["works"] }),
    "not-a-companion/package.json": { name: "other", version: "1.0.0" },
  });
  const rows = await libraryHealth(root);
  assert.deepEqual(
    rows.map((row) => row.library),
    ["@scope/lib-one", "lib-a", "lib-b", "lib-c"],
  );
  const [one, a, b, c] = rows;
  assert.deepEqual(one.coverage, { works: 2, partial: 1, "not-on-roku": 0, total: 3 });
  assert.deepEqual([one.modules, one.absent, one.views], [["One"], ["Probed"], ["OneView"]]);
  assert.equal(one.range, "^2.0.0");
  assert.deepEqual(a.coverage, { works: 1, partial: 1, "not-on-roku": 1, total: 3 });
  assert.deepEqual([a.replacedFiles, a.setup, a.companion], [2, true, "companion-family"]);
  assert.equal(b.coverage, undefined);
  assert.deepEqual([c.supplied, c.coverage.works], [false, 1]);
  const text = formatHealth(rows);
  assert.match(
    text,
    /^Library +Written for +Works +Partial +Not on Roku +Replaced files +Companion\n/,
  );
  assert.match(text, /\nlib-b +~1\.0\.0 +no record +0 +companion-family@0\.2\.0\n/);
  assert.match(text, /\nlib-c \(uses the built-in rewrite\) +~1\.0\.0 +1 +0 +0 +0 /);
});

test("coverage can live in the library's own source tree outside the renderer", async (t) => {
  const root = packages(t, {
    "example/package.json": {
      name: "example",
      version: "1.2.3",
      type: "module",
      "react-native-roku": {
        entry: "./roku/index.ts",
        nativeModules: { Example: "./roku/Example.ts" },
      },
    },
    "example/roku/coverage.ts": coverage({ methods: ["works", "partial"] }),
  });
  const [row] = await libraryHealth(root);
  assert.equal(row.library, "example");
  assert.equal(row.range, "1.2.3");
  assert.deepEqual(row.modules, ["Example"]);
  assert.equal(row.coverage.total, 2);
  assert.deepEqual(await libraryHealth(packages(t, {})), []);
});

test("a packed companion keeps scoped targets in <folder>/roku", async (t) => {
  const root = packages(t, {
    "companion/package.json": {
      name: "@example/adapters",
      type: "module",
      "react-native-roku": { libraries: { "@scope/storage": {}, "other-library": {} } },
    },
    "companion/storage/roku/coverage.ts": coverage({ methods: ["works", "partial"] }),
  });
  const rows = await libraryHealth(root);
  assert.equal(rows.find((row) => row.library === "@scope/storage").coverage.total, 2);
  assert.equal(rows.find((row) => row.library === "other-library").coverage, undefined);
});
