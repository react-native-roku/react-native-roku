import assert from "node:assert/strict";
import test from "node:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { packageRoot } from "./index.mjs";
import { discoverRouteFiles, findRoutesDirectory, routerAppSource } from "./expoRoutes.mjs";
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
  write("roku.config.json", JSON.stringify(config));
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

test("the routes folder is app, then src/app, or the configured one", (t) => {
  const root = project(t, { "src/app/index.tsx": "", "routes/index.tsx": "" });
  assert.equal(findRoutesDirectory(root), resolve(root, "src/app"));
  assert.equal(findRoutesDirectory(root, "routes"), resolve(root, "routes"));
  assert.equal(findRoutesDirectory(root, "missing"), null);
  mkdirSync(resolve(root, "app"));
  assert.equal(findRoutesDirectory(root), resolve(root, "app"));
});

test("an app with an app folder and no src/App.tsx is an Expo Router app", (t) => {
  const root = project(t, { "app/index.tsx": "export default () => null;" });
  const config = readRokuConfig(root);
  assert.equal(config.entry, "expo-router/entry");
  assert.equal(config.routes, resolve(root, "app"));
});

test("src/App.tsx stays the entry when the app has both", (t) => {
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

test("an Expo Router entry without a routes folder says where to put it", (t) => {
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

test("the example app builds with the package's esbuild path", async (t) => {
  const root = project(t);
  cpSync(resolve(packageRoot, "examples/router-stack/app"), resolve(root, "app"), {
    recursive: true,
  });
  cpSync(
    resolve(packageRoot, "examples/router-stack/roku.config.json"),
    resolve(root, "roku.config.json"),
  );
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
