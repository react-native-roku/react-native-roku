import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { auditApp, auditExitCode, discoverSources, renderAudit } from "./appAudit.mjs";

const cli = fileURLToPath(new URL("../bin/react-native-roku.mjs", import.meta.url));
function app(files) {
  const root = mkdtempSync(join(tmpdir(), "roku-audit-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
const find = (report, module, name) =>
  report.items.find((item) => item.module === module && item.name === name);

test("migration: reports named, default and namespace imports with their Roku status", () => {
  const root = app({
    "App.tsx": `import { View, ToastAndroid, UTFSequence, unstable_createVirtualCollectionView } from "react-native";
import * as RN from "react-native";
import ReactNative from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ViewProps } from "react-native";
RN.PixelRatio.get();
ReactNative.Dimensions.get("window");
AsyncStorage.getItem("a");
export const label = UTFSequence.BULLET;
export const x = <View />;
ToastAndroid.show("hi", ToastAndroid.SHORT);
unstable_createVirtualCollectionView({});
`,
  });
  try {
    const report = auditApp({ root });
    assert.equal(report.schema, "react-native-roku-audit/v1");
    assert.equal(report.filesScanned, 1);
    // Android-only APIs warn and do nothing; only internals a made-up answer would break still throw.
    assert.equal(find(report, "react-native", "ToastAndroid").status, "no-op");
    assert.equal(
      find(report, "react-native", "unstable_createVirtualCollectionView").status,
      "unsupported",
    );
    assert.equal(
      find(report, "react-native", "unstable_createVirtualCollectionView").error,
      "C32_PLATFORM_API",
    );
    assert.match(
      find(report, "react-native", "unstable_createVirtualCollectionView").alternative,
      /FlatList/,
    );
    assert.equal(find(report, "react-native", "UTFSequence").status, "supported");
    // Through a namespace and through the default import.
    assert.ok(find(report, "react-native", "PixelRatio"));
    assert.ok(find(report, "react-native", "Dimensions"));
    assert.equal(
      find(report, "@react-native-async-storage/async-storage", "default").status,
      "partial",
    );
    assert.ok(!find(report, "react-native", "ViewProps"), "a type import is not a use");
    assert.ok(!find(report, "react-native", "default"));
    assert.ok(!find(report, "react-native", "*"));
    assert.equal(report.summary.unsupported, 1);
    // Most severe first.
    assert.equal(report.items[0].status, "unsupported");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("migration: only reports runtime APIs and external libraries, with browser cancellation as a no-op", () => {
  const root = app({
    "tsconfig.json": JSON.stringify({
      compilerOptions: { paths: { "@/*": ["./src/*"], "@theme": ["./src/theme.ts"] } },
    }),
    "src/App.tsx": `import { Href, Link } from "expo-router";
import { type ReactNode } from "react";
import { openBrowserAsync, openAuthSessionAsync } from "expo-web-browser";
import { type MissingType } from "types-only-package";
import "./styles.css";
import "@/styles.css";
import { theme } from "@theme";
import { title } from "@/components";
import { readFile } from "fs/promises";
import { join } from "node:path";
import "@vendor/unreviewed";
export function App({ href }: { href: Href }) {
  openBrowserAsync("https://example.com");
  return <Link href={href}>{title}</Link>;
}
`,
    "src/styles.css": "",
    "src/theme.ts": 'export const theme = "dark";',
    "src/components/index.tsx": 'export const title = "Example";',
  });
  try {
    const report = auditApp({ root });
    assert.deepEqual(report.otherLibraries, ["@vendor/unreviewed"]);
    assert.equal(find(report, "expo-router", "Href"), undefined);
    assert.ok(find(report, "expo-router", "Link"));
    assert.equal(find(report, "expo-web-browser", "openBrowserAsync").status, "no-op");
    assert.match(
      find(report, "expo-web-browser", "openBrowserAsync").limitations.join(" "),
      /resolves as cancelled/i,
    );
    assert.equal(find(report, "expo-web-browser", "openAuthSessionAsync").status, "unsupported");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("collects member uses such as Animated.Color and Platform.isTV, through a namespace too", () => {
  const root = app({
    "a.ts": `import { Animated, Platform } from "react-native";
import * as RN from "react-native";
const color = new Animated.Color("red");
const tv = Platform.isTV;
const chained = RN.Animated.Value;
`,
  });
  try {
    const report = auditApp({ root });
    const animated = find(report, "react-native", "Animated");
    assert.deepEqual(
      animated.members.map((member) => member.name),
      ["Color", "Value"],
    );
    assert.equal(animated.members[0].status, "partial");
    assert.match(animated.members[0].limitations.join(" "), /decay/);
    assert.deepEqual(
      find(report, "react-native", "Platform").members.map((member) => member.name),
      ["isTV"],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("collects literal JSX attributes, and reports spread props as unknown without expanding them", () => {
  const root = app({
    "a.tsx": `import { View, Text, Animated } from "react-native";
import * as RN from "react-native";
export const A = (extra: object) => (
  <View focusable testID="a" madeUpProp={1} {...extra}>
    <Text numberOfLines={2} />
    <Animated.View style={{}} />
    <RN.Text selectable />
  </View>
);
`,
  });
  try {
    const report = auditApp({ root });
    const view = find(report, "react-native", "View");
    assert.deepEqual(
      view.props.map((prop) => prop.name),
      ["focusable", "madeUpProp", "testID"],
    );
    const made = view.props.find((prop) => prop.name === "madeUpProp");
    assert.equal(made.status, "unclassified");
    assert.match(made.limitations[0], /not a prop of View/);
    assert.equal(view.spreadProps, 1);
    assert.equal(view.status, "unclassified", "an unknown prop makes the API unknown");
    assert.deepEqual(
      find(report, "react-native", "Text").props.map((prop) => prop.name),
      ["numberOfLines", "selectable"],
    );
    // Props of Animated.View are not checked; the component is a member of Animated.
    assert.deepEqual(
      find(report, "react-native", "Animated").members.map((member) => member.name),
      ["View"],
    );
    assert.deepEqual(find(report, "react-native", "Animated").props, []);
    const text = renderAudit(report);
    assert.match(text, /1 spread prop: the props inside are unknown to the audit/);
    assert.match(text, /UNKNOWN: not classified yet/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("migration: follows a local barrel file one level and says what it does not follow", () => {
  const root = app({
    "ui/index.ts": `import { View } from "react-native";
export { View as Box };
export { Text as Label, ToastAndroid } from "react-native";
export * from "react-native-svg";
export * from "./inner";
`,
    "ui/inner.ts": `export { Pressable } from "react-native";\n`,
    "screen.tsx": `import { Box, Label, Circle, Pressable } from "./ui";
export const S = () => (<Box tvFocusable><Label numberOfLines={1} /><Circle /><Pressable onPress={() => {}} /></Box>);
`,
  });
  try {
    const report = auditApp({ root });
    const view = find(report, "react-native", "View");
    assert.ok(view.via.includes("./ui"));
    assert.deepEqual(
      view.props.map((prop) => prop.name),
      ["tvFocusable"],
    );
    assert.deepEqual(
      find(report, "react-native", "Text").props.map((prop) => prop.name),
      ["numberOfLines"],
    );
    // `export * from "react-native-svg"` supplies Circle.
    assert.ok(find(report, "react-native-svg", "Circle"));
    // Pressable comes through ./ui -> ./inner: two levels, so the screen's props are not attributed;
    // the barrel's own re-export is still a use.
    const pressable = find(report, "react-native", "Pressable");
    assert.deepEqual(pressable.props, []);
    assert.ok(pressable.locations.some((place) => place.startsWith("ui/inner.ts")));
    assert.ok(find(report, "react-native", "ToastAndroid"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("skips tests, declarations and files for other platforms, and reads extra --paths", () => {
  const root = app({
    "src/a.tsx": `import { View } from "react-native";\nexport const a = View;\n`,
    "src/a.test.tsx": `import { ToastAndroid } from "react-native";\n`,
    "src/b.android.tsx": `import { PermissionsAndroid } from "react-native";\n`,
    "src/c.d.ts": `import { Settings } from "react-native";\n`,
    "node_modules/x/index.js": `import { Clipboard } from "react-native";\n`,
    "packages/ui/index.tsx": `import { Text } from "react-native";\nexport const t = Text;\n`,
    "packages/ui/package.json": JSON.stringify({ name: "@app/ui" }),
    "src/d.tsx": `import { Thing } from "@app/ui";\nimport { debounce } from "lodash";\nimport { Foo } from "react-native/Libraries/Foo";\nexport { Thing, debounce, Foo };\n`,
  });
  try {
    const alone = auditApp({ root: join(root, "src") });
    assert.ok(find(alone, "react-native", "View"));
    for (const name of ["ToastAndroid", "PermissionsAndroid", "Settings", "Clipboard", "Text"])
      assert.ok(!find(alone, "react-native", name), name);
    assert.deepEqual(alone.otherLibraries, ["@app/ui", "lodash"]);
    assert.equal(alone.privateImports[0].module, "react-native/Libraries/Foo");
    const both = auditApp({ root: join(root, "src"), paths: ["../packages/ui"] });
    assert.ok(find(both, "react-native", "Text"));
    assert.deepEqual(both.otherLibraries, ["lodash"], "a scanned package is the app's own code");
    assert.equal(both.filesScanned, 3);
    assert.deepEqual(
      discoverSources([join(root, "src")]).map((file) => file.split("/").at(-1)),
      ["a.tsx", "d.tsx"],
    );
    assert.throws(() => discoverSources([join(root, "nope")]), /does not exist/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("strict exit codes: unsupported fails, unclassified fails only with --strict=unclassified", () => {
  const clean = auditApp({
    root: app({ "a.tsx": `import { View } from "react-native";\nexport const a = <View />;\n` }),
  });
  assert.equal(auditExitCode(clean, "unsupported"), 0);
  assert.equal(auditExitCode(clean, "unclassified"), 0);
  const unknown = auditApp({
    root: app({
      "a.tsx": `import { View } from "react-native";\nexport const a = <View madeUpProp={1} />;\n`,
    }),
  });
  assert.equal(auditExitCode(unknown, null), 0);
  assert.equal(auditExitCode(unknown, "unsupported"), 0);
  assert.equal(auditExitCode(unknown, "unclassified"), 1);
  const unsupported = auditApp({
    root: app({
      "a.ts": `import { unstable_createVirtualCollectionView } from "react-native";\nunstable_createVirtualCollectionView({});\n`,
    }),
  });
  assert.equal(auditExitCode(unsupported, null), 0);
  assert.equal(auditExitCode(unsupported, "unsupported"), 1);
});

test("the CLI prints the report, JSON and the strict exit codes, and rejects bad options", () => {
  const root = app({
    "a.tsx": `import { View, unstable_createVirtualCollectionView } from "react-native";\nunstable_createVirtualCollectionView({});\nexport const a = <View madeUpProp={1} />;\n`,
  });
  const run = (...args) =>
    spawnSync(process.execPath, [cli, "audit", ...args], { cwd: root, encoding: "utf8" });
  try {
    const human = run();
    assert.equal(human.status, 0);
    assert.match(human.stdout, /UNSUPPORTED: throws on a Roku when used \(1\)/);
    assert.match(human.stdout, /unstable_createVirtualCollectionView {2}\[C32_PLATFORM_API\]/);
    assert.match(human.stdout, /Use instead: Use FlatList\./);
    const json = JSON.parse(run("--json").stdout);
    assert.equal(json.summary.unsupported, 1);
    assert.equal(run("--strict").status, 1);
    assert.equal(run("--strict=unclassified").status, 1);
    assert.equal(run(".", "--paths=").status, 0);
    const bad = run("--bogus");
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /Unknown option "--bogus"/);
    assert.equal(run("a", "b").status, 2);
    assert.equal(run("/does/not/exist").status, 2);
    assert.match(
      spawnSync(process.execPath, [cli, "audit", "--help"], { encoding: "utf8" }).stdout,
      /--strict=unclassified/,
    );
    assert.equal(run("--paths=missing-dir").status, 2);
    const ok = app({
      "b.tsx": `import { View } from "react-native";\nexport const b = <View />;\n`,
    });
    assert.equal(
      spawnSync(process.execPath, [cli, "audit", ok, "--strict=unclassified"], { encoding: "utf8" })
        .status,
      0,
    );
    rmSync(ok, { recursive: true, force: true });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("next steps follow the APIs actually scanned", (t) => {
  const root = app({
    "App.tsx":
      'import { FlatList, Modal, unstable_createVirtualCollectionView } from "react-native";',
  });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const text = renderAudit(auditApp({ root }));
  assert.match(text, /Replace unsupported calls/);
  assert.match(text, /Scroll past the first window/);
  assert.match(text, /Dismiss dialogs/);
  assert.doesNotMatch(text, /device keyboard/);
});
