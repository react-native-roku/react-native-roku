import assert from "node:assert/strict";
import test from "node:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { packageRoot } from "./index.mjs";
import {
  discoverRouteFiles,
  findRoutesDirectory,
  isRouterNavigationImport,
  routerAppSource,
  routerNavigationSource,
} from "../legacy/expoRoutes.mjs";
import { prepareRokuProject, readRokuConfig } from "./project.mjs";

// The project lives under the package's ignored .local directory so that React and the
// default font resolve from this checkout without installing anything.
function project(t, files = {}, config = { name: "RouterApp" }) {
  const parent = resolve(packageRoot, ".local");
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(resolve(parent, "expo-routes-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(resolve(root, path, ".."), { recursive: true });
    writeFileSync(resolve(root, path), text);
  };
  write("roku.config.json", JSON.stringify({ legacyAdapters: true, ...config }));
  for (const [path, text] of Object.entries(files)) write(path, text);
  return root;
}

test("route files are listed as a require.context lists them, with the Roku variant of each", (t) => {
  const root = project(t, {
    "app/_layout.tsx": "",
    "app/index.tsx": "",
    "app/home.tsx": "",
    "app/home.roku.tsx": "",
    "app/home.web.tsx": "",
    "app/about.native.tsx": "",
    "app/about.tsx": "",
    "app/only.ios.tsx": "",
    "app/(tabs)/_layout.tsx": "",
    "app/(tabs)/[id].tsx": "",
    "app/api/user+api.ts": "",
    "app/+html.tsx": "",
    "app/types.d.ts": "",
    "app/notes.md": "",
  });
  const found = discoverRouteFiles(resolve(root, "app"));
  assert.deepEqual(
    found.map(({ key }) => key),
    [
      "./(tabs)/[id].tsx",
      "./(tabs)/_layout.tsx",
      "./_layout.tsx",
      "./about.tsx",
      "./home.tsx",
      "./index.tsx",
    ],
  );
  const file = (key) => found.find((entry) => entry.key === key).file;
  assert.equal(file("./home.tsx"), resolve(root, "app/home.roku.tsx"));
  assert.equal(file("./about.tsx"), resolve(root, "app/about.native.tsx"));
});

test("tests, mocks, API routes and Expo Router's special files are not routes", (t) => {
  const root = project(t, {
    "app/_layout.tsx": "",
    "app/index.tsx": "",
    "app/player.tsx": "",
    "app/player.menuPop.test.tsx": "",
    "app/player.spec.ts": "",
    "app/player.test.roku.tsx": "",
    "app/__tests__/player.test.tsx": "",
    "app/__tests__/helpers.ts": "",
    "app/(tabs)/__mocks__/data.ts": "",
    "app/(tabs)/home.tsx": "",
    "app/(tabs)/home.test.tsx": "",
    "app/hello+api.ts": "",
    "app/api/users+api.tsx": "",
    "app/+middleware.ts": "",
    "app/+native-intent.ts": "",
    "app/+html.tsx": "",
    "app/+not-found.tsx": "",
    "app/types.d.ts": "",
    "app/contest.tsx": "",
    "app/specs.tsx": "",
  });
  assert.deepEqual(
    discoverRouteFiles(resolve(root, "app")).map(({ key }) => key),
    [
      "./(tabs)/home.tsx",
      "./+not-found.tsx",
      "./_layout.tsx",
      "./contest.tsx",
      "./index.tsx",
      "./player.tsx",
      "./specs.tsx",
    ],
  );
});

test("the routes folder is app, then src/app, or the configured one", (t) => {
  const root = project(t, { "src/app/index.tsx": "", "routes/index.tsx": "" });
  assert.equal(findRoutesDirectory(root), resolve(root, "src/app"));
  assert.equal(findRoutesDirectory(root, "routes"), resolve(root, "routes"));
  assert.equal(findRoutesDirectory(root, "missing"), null);
  mkdirSync(resolve(root, "app"));
  assert.equal(findRoutesDirectory(root), resolve(root, "app"));
});

test("migration: an app with an app folder and no src/App.tsx is an Expo Router app", (t) => {
  const root = project(t, { "app/index.tsx": "export default () => null;" });
  const config = readRokuConfig(root);
  assert.equal(config.entry, "expo-router/entry");
  assert.equal(config.routes, resolve(root, "app"));
});

test("migration: src/App.tsx stays the entry when the app has both", (t) => {
  const root = project(t, { "app/index.tsx": "", "src/App.tsx": "export default () => null;" });
  assert.equal(readRokuConfig(root).entry, "src/App.tsx");
  const routed = project(
    t,
    { "app/index.tsx": "", "src/App.tsx": "" },
    {
      name: "RouterApp",
      entry: "expo-router/entry",
    },
  );
  assert.equal(readRokuConfig(routed).entry, "expo-router/entry");
});

test("migration: an Expo Router entry without a routes folder says where to put it", (t) => {
  const root = project(t, {}, { name: "RouterApp", entry: "expo-router/entry" });
  assert.throws(() => readRokuConfig(root), /neither .*app nor .*src\/app exists/);
  const named = project(t, {}, { name: "RouterApp", routes: "screens" });
  assert.throws(() => readRokuConfig(named), /screens is missing/);
  const wrong = project(t, {}, { name: "RouterApp", routes: 3 });
  assert.throws(() => readRokuConfig(wrong), /"routes" must be the folder/);
});

test("the generated app lists every route and loads each one on first use", (t) => {
  const root = project(t, { "app/index.tsx": "", "app/(tabs)/feed.tsx": "" });
  const source = routerAppSource(resolve(root, "app"));
  assert.match(source, /"\.\/index\.tsx": \(\) => require\(/);
  assert.match(source, /"\.\/\(tabs\)\/feed\.tsx": \(\) => require\(/);
  assert.match(source, /ExpoRoot/);
});

test("migration: the example app builds with the package's esbuild path", async (t) => {
  const root = project(t);
  cpSync(resolve(packageRoot, "examples/router-stack/app"), resolve(root, "app"), {
    recursive: true,
  });
  cpSync(
    resolve(packageRoot, "examples/router-stack/roku.config.json"),
    resolve(root, "roku.config.json"),
  );
  cpSync(
    resolve(packageRoot, "examples/router-stack/package.template.json"),
    resolve(root, "package.json"),
  );
  cpSync(resolve(packageRoot, "examples/router-stack/app.json"), resolve(root, "app.json"));
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  assert.equal(manifest.main, "expo-router/entry");
  assert.ok(manifest.dependencies["expo-router"]);
  mkdirSync(resolve(root, "node_modules"));
  symlinkSync(packageRoot, resolve(root, "node_modules/react-native-roku"), "dir");
  const result = await prepareRokuProject(root);
  assert.equal(result.config.entry, "expo-router/entry");
  const text = readFileSync(resolve(result.generated, "application.mjs"), "utf8");
  // The routes, the Expo Router adapter and its navigators are in the bundle, and none
  // of the route files imports the real expo-router.
  for (const marker of ["Router Stack", "Open item", "Pressed ", "RokuScreen", "ExpoRoot"])
    assert.ok(text.includes(marker), marker);
  const metafile = JSON.parse(readFileSync(resolve(result.generated, "frontend.metafile.json")));
  assert.ok(
    Object.keys(metafile.inputs).some((path) => path.endsWith("src/navigation/navigators.ts")),
  );
  assert.ok(
    !Object.keys(metafile.inputs).some((path) => path.includes("node_modules/expo-router")),
  );
});

const importsOf = (metafile, suffix) => {
  const key = Object.keys(metafile.inputs).find((path) => path.endsWith(suffix));
  assert.ok(key, suffix);
  return metafile.inputs[key].imports.map((item) => item.path);
};
const navigationImport = [
  'import { ThemeProvider, DefaultTheme, useIsFocused, useNavigation } from "@react-navigation/native";',
  'import { createElement } from "react";',
  "export const Probe = () => { useIsFocused(); useNavigation(); return null; };",
  "export default function Screen() { return createElement(ThemeProvider, { value: DefaultTheme }, createElement(Probe)); }",
  "",
].join("\n");

test("migration: in an Expo Router app, React Navigation hooks imported by route files answer from the router", async (t) => {
  const root = project(t, { "app/index.tsx": navigationImport });
  const result = await prepareRokuProject(root);
  const metafile = JSON.parse(readFileSync(resolve(result.generated, "frontend.metafile.json")));
  const facade = readFileSync(resolve(result.generated, "react-navigation-router.js"), "utf8");
  // The real package still supplies everything but the hooks that read a screen's route.
  assert.match(facade, /export \* from "@react-navigation\/native"/);
  assert.match(facade, /reactNavigationFacade\.ts/);
  const imports = importsOf(metafile, "app/index.tsx");
  assert.ok(
    imports.some((path) => path.endsWith("react-navigation-router.js")),
    imports.join(),
  );
  assert.ok(!imports.some((path) => path.includes("node_modules/@react-navigation")));
  // The facade's own `export *` reaches the real library, which is bundled.
  assert.ok(
    importsOf(metafile, "react-navigation-router.js").some((path) =>
      path.includes("node_modules/@react-navigation/native/"),
    ),
  );
  assert.ok(Object.keys(metafile.inputs).some((path) => path.endsWith("reactNavigationFacade.ts")));
});

test("a router app without React Navigation installed gets the hooks alone", () => {
  const empty = mkdtempSync(resolve(tmpdir(), "rnr-no-navigation-"));
  try {
    writeFileSync(resolve(empty, "package.json"), "{}");
    const source = routerNavigationSource(empty);
    assert.doesNotMatch(source, /export \*/);
    assert.match(source, /useNavigationState, useRoute/);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test("migration: a plain React Navigation app keeps the real library", async (t) => {
  const root = project(
    t,
    { "src/App.tsx": navigationImport },
    { name: "PlainApp", entry: "src/App.tsx" },
  );
  const result = await prepareRokuProject(root);
  assert.equal(result.config.entry, "src/App.tsx");
  const metafile = JSON.parse(readFileSync(resolve(result.generated, "frontend.metafile.json")));
  const imports = importsOf(metafile, "src/App.tsx");
  assert.ok(imports.some((path) => path.includes("node_modules/@react-navigation/native/")));
  assert.ok(
    !Object.keys(metafile.inputs).some((path) => path.endsWith("reactNavigationFacade.ts")),
  );
  assert.ok(
    !Object.keys(metafile.inputs).some((path) => path.endsWith("react-navigation-router.js")),
  );
});

test("only an app's own files get the router's hooks", () => {
  const facade = "/app/.roku/generated/react-navigation-router.js";
  const take = (specifier, importer) => isRouterNavigationImport(specifier, importer, facade);
  assert.equal(take("@react-navigation/native", "/app/app/index.tsx"), true);
  assert.equal(take("@react-navigation/native", facade), false);
  assert.equal(
    take("@react-navigation/native", "/app/node_modules/@react-navigation/elements/x.js"),
    false,
  );
  assert.equal(take("@react-navigation/native-stack", "/app/app/index.tsx"), false);
  assert.equal(take("@react-navigation/native", undefined), false);
});

test("router files keep the real React Navigation themes when the package hides its manifest", (t) => {
  const root = project(t, {
    "package.json": "{}",
    "node_modules/@react-navigation/native/package.json": JSON.stringify({
      name: "@react-navigation/native",
      version: "7.0.14",
      exports: { ".": { require: "./index.cjs" } },
    }),
    "node_modules/@react-navigation/native/index.cjs": "exports.DarkTheme={dark:true};",
  });
  assert.match(routerNavigationSource(root), /export \* from "@react-navigation\/native"/);
});
