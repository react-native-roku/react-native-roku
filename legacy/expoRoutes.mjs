import { existsSync, readdirSync, statSync } from "node:fs";
import { installedPackage } from "../build/environment.mjs";
import { relative, resolve, sep } from "node:path";
import { packageRoot } from "../build/index.mjs";

/** The value of `entry` in roku.config.json that means "the app's Expo Router routes". */
export const routerEntry = "expo-router/entry";

const sourceExtensions = [".tsx", ".ts", ".jsx", ".js"];
/** Expo Router's own search order for the routes folder. */
const defaultDirectories = ["app", "src/app"];
/** Platform suffixes, best first. A Roku build takes the TV variants of a route file
 * and never the ones written for another platform. */
const preferred = ["roku", "tv", "native", ""];
const foreign = new Set(["web", "ios", "android"]);
/** Folders that hold tests and mocks. Expo Router's own context does not exclude them
 * (its apps keep tests elsewhere), but a TV build must not bundle a test file as a
 * route: it imports test libraries, and its screen can never be opened. */
const nonRouteDirectories = new Set(["__tests__", "__mocks__"]);
/** `player.test.tsx`, `player.spec.ts`, `player.test.native.tsx`. */
const testFile = /\.(?:test|spec)(?:\.|$)/;
/** Expo Router's special files that are not screens: top-level `+html` and
 * `+native-intent`, and `+api` and `+middleware` anywhere. */
const specialFile = /^(?:\+html|\+native-intent|.*\+api|.*\+middleware)$/;

/** The routes folder: the configured one, or `app` or `src/app` as Expo Router finds it. */
export function findRoutesDirectory(root, configured) {
  if (configured !== undefined) {
    const directory = resolve(root, configured);
    return existsSync(directory) && statSync(directory).isDirectory() ? directory : null;
  }
  for (const name of defaultDirectories) {
    const directory = resolve(root, name);
    if (existsSync(directory) && statSync(directory).isDirectory()) return directory;
  }
  return null;
}

/**
 * The route files below a folder as `{ key, file }`, with keys written the way a
 * `require.context` lists them ("./(tabs)/settings.tsx"). A file with a platform
 * suffix stands for the plain name: `home.roku.tsx` beats `home.tv.tsx`,
 * `home.native.tsx` and `home.tsx`, and files for the web, iOS or Android are not routes.
 */
export function discoverRouteFiles(directory) {
  const chosen = new Map();
  const visit = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : 1,
    )) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const path = resolve(current, entry.name);
      if (entry.isDirectory()) {
        if (!nonRouteDirectories.has(entry.name)) visit(path);
        continue;
      }
      const extension = sourceExtensions.find((value) => entry.name.endsWith(value));
      if (!extension || entry.name.endsWith(".d.ts") || testFile.test(entry.name)) continue;
      let stem = entry.name.slice(0, -extension.length),
        variant = "";
      const dot = stem.lastIndexOf(".");
      if (dot > 0) {
        const suffix = stem.slice(dot + 1);
        if (foreign.has(suffix)) continue;
        if (preferred.includes(suffix)) {
          variant = suffix;
          stem = stem.slice(0, dot);
        }
      }
      if (specialFile.test(stem)) continue;
      const key = `./${relative(directory, resolve(current, stem + extension))
        .split(sep)
        .join("/")}`;
      const rank = preferred.indexOf(variant),
        existing = chosen.get(key);
      if (!existing || rank < existing.rank) chosen.set(key, { key, file: path, rank });
    }
  };
  visit(directory);
  return [...chosen.values()].map(({ key, file }) => ({ key, file }));
}

/**
 * The module the build makes for an app with file-based routes: Expo Router's
 * entry, with a route context in place of `require.context`. Each route is loaded the
 * first time a screen needs it.
 */
export function routerAppSource(directory) {
  const routes = discoverRouteFiles(directory);
  return [
    'import { createElement } from "react";',
    'import { ExpoRoot } from "expo-router";',
    "const routes = {",
    ...routes.map(
      ({ key, file }) => `  ${JSON.stringify(key)}: () => require(${JSON.stringify(file)}),`,
    ),
    "};",
    "const loaded = new Map();",
    "function context(key) {",
    "  if (!loaded.has(key)) loaded.set(key, routes[key]());",
    "  return loaded.get(key);",
    "}",
    "context.keys = () => Object.keys(routes);",
    "export default function App() {",
    "  return createElement(ExpoRoot, { context });",
    "}",
    "",
  ].join("\n");
}

/** The package that the router's navigation hooks stand in for. */
const navigationPackage = "@react-navigation/native";
const nodeModules = /[\\/]node_modules[\\/]/;

/**
 * Whether an import is one of an Expo Router app's own files asking for React
 * Navigation. Libraries (which need the real contexts) and the facade itself (which
 * re-exports the real package) keep the library.
 */
export function isRouterNavigationImport(specifier, importer, facade) {
  return (
    specifier === navigationPackage &&
    !!importer &&
    importer !== facade &&
    !nodeModules.test(importer)
  );
}

/**
 * The module an Expo Router app's `@react-navigation/native` imports resolve to: the
 * real package's exports (themes, the actions, `NavigationContainer`), with the hooks
 * that read a screen's own navigation answered by the router. Without the package
 * installed, only the hooks exist.
 */
export function routerNavigationSource(root, facade) {
  let installed = true;
  try {
    installedPackage(root, navigationPackage);
  } catch {
    installed = false;
  }
  const hooks = JSON.stringify(
    facade ?? resolve(packageRoot, "src/navigation/reactNavigationFacade.ts"),
  );
  return [
    ...(installed ? [`export * from ${JSON.stringify(navigationPackage)};`] : []),
    `export { useFocusEffect, useIsFocused, useNavigation, useNavigationState, useRoute } from ${hooks};`,
    "",
  ].join("\n");
}
