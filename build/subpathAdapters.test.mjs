import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { packageRoot, resolveAdapter } from "./index.mjs";
import { libraryNativeModules } from "./libraryNativeModules.mjs";
import { rokuPlugin } from "./esbuild.mjs";

// Apps import these subpaths of adapted packages. Each has its own adapter, so
// the "adapter covers only the package itself" error does not apply.
const subpaths = {
  "expo-router/head": "expoRouterHead.ts",
  "expo-router/react-navigation": "expoRouterReactNavigation.ts",
  "expo-router/native-tabs": "expoRouterNativeTabs.ts",
  "expo-router/unstable-native-tabs": "expoRouterNativeTabs.ts",
  "expo-router/ui": "expoRouterUI.ts",
  "react-native-keyevent": "keyEvent.ts",
  "react-native-gesture-handler/ReanimatedSwipeable": "gestureHandlerSwipeable.ts",
  "react-native-gesture-handler/Swipeable": "gestureHandlerSwipeable.ts",
};

test("migration: subpaths and packages that apps import resolve to their adapters", () => {
  for (const [name, file] of Object.entries(subpaths)) {
    const path = resolveAdapter(name);
    assert.ok(path?.endsWith(file), `${name} -> ${path}`);
  }
});

test("migration: an app that imports those subpaths builds", async () => {
  const result = await build({
    stdin: {
      contents: [
        'import Head from "expo-router/head";',
        'import { useRoute, useTheme } from "expo-router/react-navigation";',
        'import { NativeTabs } from "expo-router/unstable-native-tabs";',
        'import { NativeTabs as StableNativeTabs } from "expo-router/native-tabs";',
        'import { Tabs, TabList, TabSlot, TabTrigger } from "expo-router/ui";',
        'import KeyEvent from "react-native-keyevent";',
        'import Swipeable from "react-native-gesture-handler/ReanimatedSwipeable";',
        "export default [Head, useRoute, useTheme, NativeTabs, StableNativeTabs, Tabs, TabList, TabSlot, TabTrigger, KeyEvent, Swipeable];",
      ].join("\n"),
      resolveDir: packageRoot,
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    logLevel: "silent",
    metafile: true,
    plugins: [
      rokuPlugin({
        root: packageRoot,
        library: { ...libraryNativeModules(packageRoot), legacyAdapters: true },
      }),
    ],
  });
  const inputs = Object.keys(result.metafile.inputs);
  for (const file of new Set(Object.values(subpaths)))
    assert.ok(
      inputs.some((path) => path.endsWith(file)),
      file,
    );
});
