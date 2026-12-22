import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  auditCompatibility,
  compatibility,
  discoverAdapterSurface,
  stableSymbolName,
  stableSymbolNames,
} from "./compatibility.mjs";
import { createBuildCache } from "./buildCache.mjs";
import { installedPackage } from "./environment.mjs";
import { packagedReactNativeMinor } from "./index.mjs";

test("the reviewed React Native package pin matches an installed TV alias", () => {
  const core = compatibility.modules["react-native"];
  const line = packagedReactNativeMinor();
  const { header } = JSON.parse(
    readFileSync(new URL(`../compatibility/react-native/${line}/surface.json`, import.meta.url)),
  );
  const root = mkdtempSync(resolve(tmpdir(), "roku-reviewed-tv-alias-"));
  try {
    const directory = resolve(root, "node_modules/react-native");
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      resolve(directory, "package.json"),
      JSON.stringify({ name: "react-native-tvos", version: header.reactNativeTvos.version }),
    );
    assert.equal(core.version, installedPackage(root, "react-native").version);
    assert.equal(core.reactNativeVersion, header.reactNative.version);
    assert.equal(core.reactNativeTvosVersion, header.reactNativeTvos.version);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("compatibility audit rejects unreviewed imports, unsupported APIs, members and explicit JSX props", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-import-contract-"));
  try {
    writeFileSync(
      resolve(root, "App.tsx"),
      `import {View,StyleSheet,unstable_createVirtualCollectionView,type ViewStyle} from 'react-native'; import * as RN from 'react-native';import {thing} from 'new-library';const {Text}=require('react-native');StyleSheet.unknown();RN['Missing']();export const App=()=> <View inventedProp={1} {...thing}><Text>Hi</Text></View>;`,
    );
    const result = auditCompatibility({ root, files: ["App.tsx"] });
    assert.equal(result.status, "failed");
    for (const text of [
      "unstable_createVirtualCollectionView is unsupported",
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
test("TypeScript symbol ids are not part of the API inventory", () => {
  assert.equal(stableSymbolName("__@iterator@213"), "__@iterator");
  assert.equal(stableSymbolName("__@unscopables@519"), "__@unscopables");
  assert.equal(stableSymbolName("__@toPrimitive@7"), "__@toPrimitive");
  // Ordinary names, including ones with an @ or digits, are left alone.
  for (const name of ["at", "__proto__", "onPress", "item@2", "__@iterator", "x__@a@1"])
    assert.equal(stableSymbolName(name), name);
  // A registry written before and after an unrelated change compares equal, without repeats.
  assert.deepEqual(
    stableSymbolNames(["__@iterator@213", "__@unscopables@519", "at", "__@iterator@900"]),
    ["__@iterator", "__@unscopables", "at"],
  );
  assert.deepEqual(
    stableSymbolNames(["__@iterator@1", "at"]),
    stableSymbolNames(["__@iterator@2", "at"]),
  );
});
test("the inventory of an adapter does not depend on symbol ids", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-symbol-ids-"));
  const surface = (extra) => {
    writeFileSync(
      resolve(root, "adapter.ts"),
      `${extra}\nexport function Skia(props: string[] & { color?: string }) { return null; }\nexport const List = Object.assign((x: string) => x, { at: 1 });\n`,
    );
    return discoverAdapterSurface(root, { adapter: { source: "adapter.ts" } });
  };
  try {
    const before = surface("");
    // Another declaration moves every symbol id.
    const after = surface(
      Array.from(
        { length: 40 },
        (_, index) => `export interface Extra${index} { a: Map<string, Set<number>>; }`,
      ).join("\n"),
    );
    assert.deepEqual(after.adapter.Skia, before.adapter.Skia);
    assert.ok(before.adapter.Skia.props.includes("__@iterator"));
    assert.ok(!JSON.stringify(before).match(/__@[a-z]+@\d/i));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an awaited destructured default import does not authorize namespace access", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-awaited-import-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const audit = (source) => {
    writeFileSync(resolve(root, "App.ts"), source);
    return auditCompatibility({
      root,
      files: ["App.ts"],
      libraries: { storage: { imports: ["default"] } },
    });
  };
  assert.deepEqual(audit('const {default: store}=await import("storage")').violations, []);
  assert.equal(audit('const all=await import("storage")').violations.length, 1);
  assert.equal(audit('const {remove}=await import("storage")').violations.length, 1);
});
