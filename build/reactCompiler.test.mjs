import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { TraceMap, originalPositionFor } from "@jridgewell/trace-mapping";
import { packageRoot } from "./index.mjs";
import { prepareRokuProject } from "./project.mjs";

// The project lives under the package's ignored .local directory so that React
// and the default font resolve from this checkout without installing anything.
function project(t, { config = {}, files = {} } = {}) {
  const parent = resolve(packageRoot, ".local");
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(resolve(parent, "react-compiler-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(resolve(root, path, ".."), { recursive: true });
    writeFileSync(resolve(root, path), text);
  };
  write("roku.config.json", JSON.stringify({ name: "App", entry: "src/App.tsx", ...config }));
  write(
    "src/App.tsx",
    [
      'import { View, Text } from "react-native";',
      'import { Bailout } from "./Bailout";',
      "export default function App({ title }: { title: string }) {",
      "  return <View><Text>{title}</Text><Bailout /></View>;",
      "}",
      "",
    ].join("\n"),
  );
  // The compiler cannot memoize a component that mutates its props.
  write(
    "src/Bailout.tsx",
    [
      'import { Text } from "react-native";',
      "export function Bailout(props: { items?: number[] }) {",
      "  const items = props.items ?? [];",
      "  items.push(1);",
      "  props.items = items;",
      "  return <Text>{items.length}</Text>;",
      "}",
      "",
    ].join("\n"),
  );
  // A file outside src and anything under node_modules must stay as written.
  write("node_modules/library/package.json", '{"name":"library","main":"index.js"}');
  write(
    "node_modules/library/index.js",
    'import { createElement } from "react";\nexport function Library(props) { return createElement("div", null, props.value); }\n',
  );
  for (const [path, text] of Object.entries(files)) write(path, text);
  return root;
}
const compilerImport = /(?:react\/compiler-runtime|src\/react-native\/compilerRuntime)/;
const application = (result) => readFileSync(resolve(result.generated, "application.mjs"), "utf8");
/** The bundled source of one function, which is enough to see whether it was memoized. */
const bundledFunction = (text, name) => {
  const start = text.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} is bundled`);
  const end = text.indexOf("\n}\n", start);
  return text.slice(start, end === -1 ? start + 400 : end);
};
// The compiled code calls `c(size)` from this package's react/compiler-runtime.
const memoized = /\bc\d*\)?\(\d+\)/;

test("application source is compiled by default and keeps source maps", async (t) => {
  const root = project(t);
  const result = await prepareRokuProject(root);
  assert.equal(result.config.reactCompiler, true);
  const text = application(result);
  // The compiler's cache hook is bundled from this package's runtime module (it wraps React's).
  assert.match(bundledFunction(text, "App"), memoized);
  assert.doesNotMatch(bundledFunction(text, "Bailout"), memoized);
  const metafile = JSON.parse(readFileSync(resolve(result.generated, "frontend.metafile.json")));
  assert.ok(Object.keys(metafile.inputs).some((path) => compilerImport.test(path)));
  const map = JSON.parse(readFileSync(resolve(result.generated, "application.mjs.map"), "utf8"));
  assert.ok(map.sources.some((source) => source.endsWith("src/App.tsx")));
  assert.ok(map.sources.some((source) => source.endsWith("src/Bailout.tsx")));
  // Compiled code still points at the line the developer wrote.
  const lines = text.split("\n");
  const line = lines.findIndex((value, index) => /children: title/.test(value) && index > 0);
  const original = originalPositionFor(new TraceMap(map), {
    line: line + 1,
    column: lines[line].indexOf("children: title"),
  });
  assert.match(original.source, /src\/App\.tsx$/);
  assert.equal(original.line, 4);
});

test('"reactCompiler": false builds the source as written', async (t) => {
  const root = project(t, { config: { reactCompiler: false } });
  const result = await prepareRokuProject(root);
  assert.doesNotMatch(application(result), /compiler_runtime/);
  const metafile = JSON.parse(readFileSync(resolve(result.generated, "frontend.metafile.json")));
  assert.ok(!Object.keys(metafile.inputs).some((path) => compilerImport.test(path)));
});

test("a component the compiler cannot handle still builds, and node_modules is untouched", async (t) => {
  const root = project(t, {
    files: {
      "src/Broken.tsx": [
        'import { useState } from "react";',
        'import { Text } from "react-native";',
        "export function Broken({ value }: { value: number }) {",
        "  // The compiler rejects a hook that is called conditionally.",
        "  if (value > 0) {",
        "    const [count] = useState(0);",
        "    return <Text>{count}</Text>;",
        "  }",
        "  return <Text>{value}</Text>;",
        "}",
      ].join("\n"),
    },
  });
  writeFileSync(
    resolve(root, "src/App.tsx"),
    [
      'import { View, Text } from "react-native";',
      'import { Bailout } from "./Bailout";',
      'import { Broken } from "./Broken";',
      'import { Library } from "library";',
      "export default function App({ title }: { title: string }) {",
      '  return <View><Text>{title}</Text><Bailout /><Broken value={1} /><Library value="x" /></View>;',
      "}",
      "",
    ].join("\n"),
  );
  const library = readFileSync(resolve(root, "node_modules/library/index.js"), "utf8");
  const result = await prepareRokuProject(root);
  const text = application(result);
  assert.match(bundledFunction(text, "App"), memoized);
  // Components the compiler rejects stay as written, and so do packages.
  assert.doesNotMatch(bundledFunction(text, "Bailout"), memoized);
  assert.doesNotMatch(bundledFunction(text, "Broken"), memoized);
  assert.doesNotMatch(bundledFunction(text, "Library"), memoized);
  assert.equal(readFileSync(resolve(root, "node_modules/library/index.js"), "utf8"), library);
});

test("a syntax error is reported by esbuild, not hidden by the compiler", async (t) => {
  const root = project(t, { files: { "src/Bailout.tsx": "export function Bailout( {{{" } });
  await assert.rejects(prepareRokuProject(root), /Bailout\.tsx|Expected|Unexpected/);
});
