import { dirname, resolve } from "node:path";
import {
  routerEntry,
  findRoutesDirectory,
  routerAppSource,
  routerNavigationSource,
  isRouterNavigationImport,
} from "./expoRoutes.mjs";
import {
  navigationFromApp,
  navigationWorkspaceWarning,
  reactNavigationLeaf,
} from "./reactNavigation.mjs";
import { nativewindLeaf, nativewindProjectPlugin } from "./nativewind.mjs";
export {
  routerEntry as entry,
  findRoutesDirectory,
  isRouterNavigationImport,
  nativewindProjectPlugin as esbuildPlugin,
};
export const sharedPackages = ["@tanstack/react-query"];
export const entryLabel = "Expo Router";
export const facadeFile = "react-navigation-router.js";
export function prepareEntry({ root, routes, entries, library }) {
  const file = entries.get("expo-router/react-navigation");
  return {
    source: routerAppSource(routes),
    facade:
      file || library.legacyAdapters || library.keep.has("expo-router")
        ? routerNavigationSource(root, file)
        : undefined,
  };
}
export function resolveLibrary({ specifier, importer, root, fileOrder, library, require }) {
  const fromApp = navigationFromApp(specifier, importer && dirname(importer), root);
  const path =
    (library.legacyAdapters ? nativewindLeaf(specifier, importer, require) : null) ??
    reactNavigationLeaf(
      specifier,
      fromApp ? resolve(root, "package.json") : importer,
      root,
      fileOrder,
    );
  return path || fromApp
    ? { path, fromApp, warning: fromApp ? navigationWorkspaceWarning : undefined }
    : undefined;
}
