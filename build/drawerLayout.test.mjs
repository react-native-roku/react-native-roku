import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { rokuPlugin } from "./esbuild.mjs";
import { packageRoot } from "./index.mjs";
import { reactNavigationLeaf } from "../legacy/reactNavigation.mjs";

// The platform files of react-native-drawer-layout, as the package lays them out: a web
// `Drawer` that calls `addEventListener` on a view (it throws on a Roku view), a
// `Drawer.native` that uses Reanimated and gesture-handler, and a `GestureHandler` that
// does nothing beside the `.android` one that re-exports react-native-gesture-handler.
// These files are written for this test; they use the same libraries the real ones do.
const drawerLayoutFiles = {
  "package.json": JSON.stringify({
    name: "react-native-drawer-layout",
    version: "4.2.13",
    main: "./lib/module/index.js",
  }),
  "lib/module/index.js": 'export { Drawer } from "./views/Drawer";\n',
  "lib/module/views/Drawer.js": `
    import * as React from "react";
    import { View } from "react-native";
    export function Drawer({ children }) {
      const ref = React.useRef(null);
      React.useEffect(() => { ref.current.addEventListener("transitionend", () => {}); }, []);
      return React.createElement(View, { ref }, children);
    }`,
  "lib/module/views/Drawer.native.js": `
    import * as React from "react";
    import { View, useWindowDimensions } from "react-native";
    import Animated, { ReduceMotion, runOnJS, useAnimatedProps, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
    import { Gesture, GestureDetector, GestureHandlerRootView, GestureState } from "./GestureHandler";
    import { Overlay } from "./Overlay";
    export function Drawer({ open, renderDrawerContent, children }) {
      const { width } = useWindowDimensions();
      const progress = useSharedValue(open ? 1 : 0);
      React.useEffect(() => {
        progress.value = withSpring(open ? 1 : 0, { reduceMotion: ReduceMotion.Never });
      }, [open, progress]);
      const style = useAnimatedStyle(() => ({ transform: [{ translateX: (progress.value - 1) * 200 }] }));
      const props = useAnimatedProps(() => ({ pointerEvents: progress.value ? "auto" : "none" }));
      const pan = Gesture.Pan().onStart(() => runOnJS(() => GestureState.ACTIVE)());
      return React.createElement(GestureHandlerRootView, { style: { flex: 1 } },
        React.createElement(GestureDetector, { gesture: pan },
          React.createElement(View, { style: { flex: 1, width } }, children,
            React.createElement(Overlay, { progress }),
            React.createElement(Animated.View, { style, animatedProps: props }, renderDrawerContent()))));
    }`,
  "lib/module/views/Overlay.js":
    'export const Overlay = () => { throw new Error("web overlay"); };\n',
  "lib/module/views/Overlay.native.js": `
    import * as React from "react";
    import { View } from "react-native";
    export const Overlay = () => React.createElement(View, {});`,
  "lib/module/views/GestureHandler.js":
    "export const Gesture = undefined;\nexport const GestureDetector = ({ children }) => children;\nexport const GestureHandlerRootView = ({ children }) => children;\nexport const GestureState = {};\n",
  "lib/module/views/GestureHandler.android.js":
    'export { Gesture, GestureDetector, GestureHandlerRootView, State as GestureState } from "react-native-gesture-handler";\n',
};

function fixture() {
  const parent = resolve(packageRoot, ".local");
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(resolve(parent, "drawer-layout-"));
  writeFileSync(resolve(root, "roku.config.json"), '{"legacyAdapters":true}');
  const write = (path, text) => {
    mkdirSync(resolve(root, path, ".."), { recursive: true });
    writeFileSync(resolve(root, path), text);
  };
  write("package.json", '{"name":"drawer-app","private":true}');
  for (const [path, text] of Object.entries(drawerLayoutFiles))
    write(`node_modules/react-native-drawer-layout/${path}`, text);
  write(
    "node_modules/@react-navigation/drawer/package.json",
    '{"name":"@react-navigation/drawer","version":"7.14.5","main":"./lib/module/index.js"}',
  );
  write(
    "node_modules/@react-navigation/drawer/lib/module/utils/addCancelListener.js",
    "export const addCancelListener = () => { document.body.addEventListener('keyup', () => {}); };\n",
  );
  write(
    "node_modules/@react-navigation/drawer/lib/module/utils/addCancelListener.native.js",
    'import { BackHandler } from "react-native";\nexport const addCancelListener = (callback) => { const s = BackHandler.addEventListener("hardwareBackPress", callback); return () => s.remove(); };\n',
  );
  write(
    "node_modules/@react-navigation/drawer/lib/module/index.js",
    'import { addCancelListener } from "./utils/addCancelListener";\nexport { addCancelListener };\n',
  );
  return { root, lib: resolve(root, "node_modules/react-native-drawer-layout/lib/module") };
}

test("inside react-native-drawer-layout, a .native file beats the plain one and .android beats a do-nothing file", () => {
  const { root, lib } = fixture();
  try {
    const importer = join(lib, "views/Drawer.native.js");
    assert.equal(reactNavigationLeaf("./Overlay", importer), join(lib, "views/Overlay.native.js"));
    assert.equal(
      reactNavigationLeaf("./Overlay.js", importer),
      join(lib, "views/Overlay.native.js"),
    );
    assert.equal(
      reactNavigationLeaf("./GestureHandler", importer),
      join(lib, "views/GestureHandler.android.js"),
    );
    // The package entry takes the native Drawer too.
    assert.equal(
      reactNavigationLeaf("./views/Drawer", join(lib, "index.js")),
      join(lib, "views/Drawer.native.js"),
    );
    // A file with no platform variant, a package import and another package are left alone.
    assert.equal(reactNavigationLeaf("./Missing", importer), null);
    assert.equal(reactNavigationLeaf("react-native-reanimated", importer), null);
    assert.equal(reactNavigationLeaf("./Overlay", join(root, "node_modules/other/lib/a.js")), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("@react-navigation/drawer closes with Back through its .native cancel listener", () => {
  const { root } = fixture();
  try {
    const dir = join(root, "node_modules/@react-navigation/drawer/lib/module");
    assert.equal(
      reactNavigationLeaf("./utils/addCancelListener", join(dir, "index.js")),
      join(dir, "utils/addCancelListener.native.js"),
    );
    assert.equal(reactNavigationLeaf("./other", join(dir, "index.js")), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("migration: a drawer from react-native-drawer-layout renders on the host runtime and does not use the web files", async () => {
  const { root } = fixture();
  try {
    writeFileSync(
      resolve(root, "entry.js"),
      `
      import { createElement } from "react";
      import { Text } from "react-native";
      import { Drawer } from "react-native-drawer-layout";
      import { addCancelListener } from "@react-navigation/drawer";
      import { NativeInput } from ${JSON.stringify(resolve(packageRoot, "src/react-native/NativeInput"))};
      import { createNativeRoot } from ${JSON.stringify(resolve(packageRoot, "src/react-native/createNativeRoot"))};
      import { RecordingSceneGraph } from ${JSON.stringify(resolve(packageRoot, "src/testing/RecordingSceneGraph"))};
      export async function run() {
        const scene = new RecordingSceneGraph(), errors = [];
        const root = createNativeRoot(scene, {
          input: new NativeInput(),
          viewport: { width: 1280, height: 720 },
          text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (v) => String(v).length * 8 }) },
          onError: (error) => errors.push(String(error && error.message)),
        });
        root.render(createElement(Drawer, { open: true, renderDrawerContent: () => createElement(Text, {}, "menu-item") }, createElement(Text, {}, "main-content")));
        for (let index = 0; index < 6; index++) { await root.whenCommitted(); root.flush(); }
        const texts = [...scene.nodes.values()].map((node) => node.fields.text).filter((text) => typeof text === "string");
        root.unmount();
        return { texts, errors, cancel: typeof addCancelListener };
      }`,
    );
    const result = await build({
      entryPoints: [resolve(root, "entry.js")],
      absWorkingDir: root,
      bundle: true,
      write: false,
      format: "esm",
      platform: "neutral",
      jsx: "automatic",
      logLevel: "silent",
      metafile: true,
      define: { __DEV__: "true" },
      plugins: [rokuPlugin({ root })],
    });
    const inputs = Object.keys(result.metafile.inputs).map((path) => path.split("\\").join("/"));
    for (const file of [
      "views/Drawer.native.js",
      "views/Overlay.native.js",
      "views/GestureHandler.android.js",
      "utils/addCancelListener.native.js",
    ])
      assert.ok(
        inputs.some((path) => path.endsWith(file)),
        file,
      );
    for (const file of ["views/Drawer.js", "views/Overlay.js", "views/GestureHandler.js"])
      assert.ok(!inputs.some((path) => path.endsWith(file)), `${file} is the web variant`);
    const bundle = resolve(root, "bundle.mjs");
    writeFileSync(bundle, result.outputFiles[0].text);
    const { run } = await import(pathToFileURL(bundle).href);
    const outcome = await run();
    assert.deepEqual(outcome.errors, []);
    assert.deepEqual(outcome.texts.sort(), ["main-content", "menu-item"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
