// Run with: node --test roku/*.test.mjs  (Node 24 or newer), from a folder that has
// react-native-safe-area-context installed, or with REACT_NATIVE_SAFE_AREA_CONTEXT_DIR
// naming its folder. Fails when the library's native boundary has a name the Roku
// tables do not classify, or when a native name is not supplied by this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blockMembers, checkClassified, filesUnder, library, unionValues } from "./testSupport.mjs";
import {
  constants,
  count,
  edgeNames,
  eventFields,
  metricsFields,
  moduleMembers,
  names,
  providerProps,
  tables,
  values,
  viewProps,
} from "./coverage.ts";

const lib = library();
const moduleSpec = lib.read("src/specs/NativeSafeAreaContext.ts");
const providerSpec = lib.read("src/specs/NativeSafeAreaProvider.ts");
const viewSpec = lib.read("src/specs/NativeSafeAreaView.ts");
const typesSource = lib.read("src/SafeArea.types.ts");

const specModuleMembers = blockMembers(moduleSpec, "export interface Spec extends TurboModule {");
const specConstants = blockMembers(moduleSpec, "getConstants: () => {");
const specMetrics = blockMembers(moduleSpec, "initialWindowMetrics?: {");
const specProviderProps = blockMembers(
  providerSpec,
  "export interface NativeProps extends ViewProps {",
);
const specEventFields = blockMembers(providerSpec, "export type Event = Readonly<{");
const specViewProps = blockMembers(viewSpec, "export interface NativeProps extends ViewProps {");
const specEdges = blockMembers(viewSpec, "edges?: Readonly<{");
const specValues = [
  ...unionValues(viewSpec, "mode?: WithDefault<").map((value) => `mode=${value}`),
  ...unionValues(viewSpec, "cornerAdaptation?: WithDefault<").map(
    (value) => `cornerAdaptation=${value}`,
  ),
  ...unionValues(typesSource, "export type EdgeMode =").map((value) => `edge=${value}`),
];

/** The native names the library's JavaScript looks up, and the ones its Android and iOS code registers. */
function nativeNames() {
  const asked = new Set();
  const lookup =
    /(?:codegenNativeComponent|requireNativeComponent|TurboModuleRegistry\.(?:get|getEnforcing))\s*(?:<[^>]*>)?\s*\(\s*['"]([^'"]+)['"]/g;
  for (const file of filesUnder(lib.folder, "src"))
    if (/\.(tsx?|jsx?)$/.test(file))
      for (const match of lib.read(file).matchAll(lookup)) asked.add(match[1]);
  const registered = new Set();
  for (const file of filesUnder(lib.folder, "android/src/main")) {
    if (!file.endsWith(".kt") && !file.endsWith(".java")) continue;
    for (const match of lib.read(file).matchAll(/(?:REACT_CLASS|NAME)\s*=\s*"([^"]+)"/g))
      registered.add(match[1]);
  }
  for (const file of filesUnder(lib.folder, "ios")) {
    if (!/\.(m|mm)$/.test(file)) continue;
    for (const match of lib.read(file).matchAll(/RCT_EXPORT_MODULE\(\s*(\w+)\s*\)/g))
      registered.add(match[1]);
  }
  return { asked, registered };
}

test("the spec files were parsed (guards the parser itself)", () => {
  assert.ok(specModuleMembers.includes("getConstants"), specModuleMembers.join());
  assert.ok(specConstants.includes("initialWindowMetrics"), specConstants.join());
  assert.ok(specMetrics.length >= 4, specMetrics.join());
  assert.ok(specProviderProps.includes("onInsetsChange"), specProviderProps.join());
  assert.ok(specEventFields.length >= 4, specEventFields.join());
  assert.ok(
    specViewProps.includes("edges") && specViewProps.includes("mode"),
    specViewProps.join(),
  );
  assert.deepEqual([...specEdges].sort(), ["bottom", "left", "right", "top"]);
  assert.ok(
    specValues.includes("mode=margin") && specValues.includes("edge=maximum"),
    specValues.join(),
  );
});

test("every native name the library asks for or registers is classified", () => {
  const { asked, registered } = nativeNames();
  assert.ok(asked.has("RNCSafeAreaProvider"), `found ${[...asked].join()}`);
  assert.ok(registered.has("RNCSafeAreaProvider"), `found ${[...registered].join()}`);
  checkClassified("native name", new Set([...asked, ...registered]), names);
});

test("every member of the module's spec is classified", () => {
  checkClassified("module member", specModuleMembers, moduleMembers);
  checkClassified("constant", specConstants, constants);
  checkClassified("field of initialWindowMetrics", specMetrics, metricsFields);
});

test("every native prop and event field is classified", () => {
  checkClassified("provider prop", specProviderProps, providerProps);
  checkClassified("onInsetsChange event field", specEventFields, eventFields);
  checkClassified("view prop", specViewProps, viewProps);
  checkClassified("edge", specEdges, edgeNames);
});

test("every value of an enumerated prop is classified", () => {
  checkClassified("value", specValues, values);
});

test("the props the iOS view managers export are all classified", () => {
  const exported = new Set();
  for (const file of filesUnder(lib.folder, "ios"))
    if (file.endsWith(".m") || file.endsWith(".mm"))
      for (const match of lib.read(file).matchAll(/RCT_EXPORT_VIEW_PROPERTY\(\s*(\w+)\s*,/g))
        exported.add(match[1]);
  assert.ok(exported.has("edges"), `found ${[...exported].join()}`);
  for (const name of exported)
    assert.ok(
      Object.hasOwn(viewProps, name) || Object.hasOwn(providerProps, name),
      `the iOS view managers export ${name}, which roku/coverage.ts does not classify`,
    );
});

test("prints the library's Roku health number", () => {
  const pad = (value, width) => String(value).padEnd(width);
  const lines = [
    `${pad(`react-native-safe-area-context ${lib.version} on Roku`, 44)} works  partial  not-on-roku  total`,
  ];
  const all = { works: 0, partial: 0, "not-on-roku": 0, total: 0 };
  for (const [name, table] of Object.entries(tables)) {
    const c = count(table);
    lines.push(
      `${pad(name, 44)} ${pad(c.works, 6)} ${pad(c.partial, 8)} ${pad(c["not-on-roku"], 12)} ${c.total}`,
    );
    for (const key of Object.keys(all)) all[key] += c[key];
  }
  lines.push(
    `${pad("all", 44)} ${pad(all.works, 6)} ${pad(all.partial, 8)} ${pad(all["not-on-roku"], 12)} ${all.total}`,
  );
  console.log(lines.join("\n"));
  assert.equal(all.works + all.partial + all["not-on-roku"], all.total);
});

test("the files the Roku build may pick: the only .native file is InitialWindow, which reads the module", () => {
  const sources = filesUnder(lib.folder, "src").filter((file) => /\.(tsx?|jsx?)$/.test(file));
  const native = sources.filter((file) => /\.native\.[tj]sx?$/.test(file));
  assert.deepEqual(native, ["src/InitialWindow.native.ts"]);
  assert.match(
    lib.read("src/InitialWindow.native.ts"),
    /NativeSafeAreaContext\?\.getConstants\?\.\(\)/,
  );
  // Everything else the library imports for the native specs has one plain file and, for
  // the web and Windows, files with their own suffix that Roku does not pick.
  for (const plain of [
    "src/NativeSafeAreaProvider.tsx",
    "src/SafeAreaView.tsx",
    "src/SafeAreaContext.tsx",
    "src/InitialWindow.ts",
  ])
    assert.ok(sources.includes(plain), `${plain} is gone`);
  assert.deepEqual(
    sources.filter((file) => /\.(roku|tv|android|ios)\.[tj]sx?$/.test(file)),
    [],
    "a platform file Roku would pick has appeared",
  );
  assert.equal(JSON.parse(lib.read("package.json"))["react-native"], "src/index.tsx");
});
