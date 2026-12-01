import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { auditCompatibility } from "./compatibility.mjs";
import { createBuildCache } from "./buildCache.mjs";
test("compatibility audit rejects unreviewed imports, unsupported APIs, members and explicit JSX props", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-import-contract-"));
  try {
    writeFileSync(
      resolve(root, "App.tsx"),
      `import {View,StyleSheet,usePressability,type ViewStyle} from 'react-native'; import * as RN from 'react-native';import {thing} from 'new-library';const {Text}=require('react-native');StyleSheet.unknown();RN['Missing']();export const App=()=> <View inventedProp={1} {...thing}><Text>Hi</Text></View>;`,
    );
    const result = auditCompatibility({ root, files: ["App.tsx"] });
    assert.equal(result.status, "failed");
    for (const text of [
      "usePressability is unsupported",
      "Unreviewed library new-library",
      "StyleSheet.unknown",
      "Missing",
      "prop inventedProp",
    ])
      assert.ok(
        result.violations.some((value) => value.message.includes(text)),
        text,
      );
    assert.ok(result.dynamic.some((value) => value.kind === "spread-props"));
    assert.ok(!result.violations.some((value) => value.message.includes("ViewStyle")));
    writeFileSync(
      resolve(root, "App.tsx"),
      `import {View,Text,StyleSheet} from 'react-native';StyleSheet.create({});export const App=()=> <View><Text>Hi</Text></View>;`,
    );
    assert.equal(auditCompatibility({ root, files: ["App.tsx"] }).status, "passed");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("namespace imports do not bypass reviewed third-party API names", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-namespace-contract-"));
  try {
    writeFileSync(
      resolve(root, "App.ts"),
      "import * as Library from 'reviewed';Library.accepted();Library.unreviewed();Library['computed']();",
    );
    const result = auditCompatibility({
      root,
      files: ["App.ts"],
      libraries: { reviewed: { version: "1.0.0", imports: ["*", "accepted"] } },
    });
    assert.equal(result.status, "failed");
    assert.deepEqual(result.violations.map((value) => value.message).sort(), [
      "Unreviewed library API reviewed.computed",
      "Unreviewed library API reviewed.unreviewed",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("a cache gives the same findings as a full audit, and only an audit input is a miss", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-audit-cache-"));
  try {
    const cache = createBuildCache({ directory: resolve(root, "cache") });
    const write = (name, text) => writeFileSync(resolve(root, name), text);
    write(
      "A.tsx",
      `import {View,PlatformColor} from 'react-native';import {thing} from 'new-library';export const A=()=> <View inventedProp={1} {...thing}/>;`,
    );
    write(
      "B.ts",
      `import {Text} from 'react-native';export const B = Text;\nexport const lazy = () => import(name);`,
    );
    write("C.ts", `export const C = 1;`);
    const audit = (extra = {}) =>
      auditCompatibility({ root, files: ["A.tsx", "B.ts", "C.ts"], cache, ...extra });
    const uncached = auditCompatibility({ root, files: ["A.tsx", "B.ts", "C.ts"] });
    assert.ok(uncached.violations.length && uncached.imports.length && uncached.dynamic.length);

    assert.deepEqual(audit(), uncached, "a first run stores what it found");
    assert.deepEqual([cache.stats.hits, cache.stats.stored], [0, 3]);
    assert.deepEqual(audit(), uncached, "a second run is identical, in the same order");
    assert.deepEqual([cache.stats.hits, cache.stats.stored], [3, 3]);

    write("C.ts", `export const C = 2;`);
    assert.deepEqual(audit(), auditCompatibility({ root, files: ["A.tsx", "B.ts", "C.ts"] }));
    assert.deepEqual(
      [cache.stats.hits, cache.stats.stored],
      [5, 4],
      "only the edited file was audited again",
    );

    // Each input of the audit is part of the key.
    const before = cache.stats.hits;
    audit({ libraries: { "new-library": { version: "1.0.0" } } });
    audit({ workspacePrefixes: ["@app/"] });
    assert.equal(cache.stats.hits, before, "libraries and workspace prefixes are inputs");
    assert.deepEqual(
      audit({ libraries: { "new-library": { version: "1.0.0" } } }).violations.map(
        (v) => v.message,
      ),
      auditCompatibility({
        root,
        files: ["A.tsx", "B.ts", "C.ts"],
        libraries: { "new-library": { version: "1.0.0" } },
      }).violations.map((v) => v.message),
    );
    // The same bytes at another path are another file.
    write("D.ts", readFileSync(resolve(root, "B.ts"), "utf8"));
    const withD = auditCompatibility({ root, files: ["B.ts", "D.ts"], cache });
    assert.deepEqual(withD, auditCompatibility({ root, files: ["B.ts", "D.ts"] }));
    assert.deepEqual([...new Set(withD.imports.map((entry) => entry.file))], ["B.ts", "D.ts"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
