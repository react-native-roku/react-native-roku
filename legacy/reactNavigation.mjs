import { createRequire } from "node:module";
import { resolveRokuRelative } from "../build/resolution.mjs";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { findPackage } from "../build/packageResolution.mjs";

/** The platform leaves of `@react-navigation/native` that a Roku build must
 * take from the React Native variant. The portable variant of the first two
 * does nothing on a TV (`useBackButton` never listens for Back) or needs a
 * browser (`useDocumentTitle` reads `document`, `useLinking` reads
 * `window.history`). The React Native variants only call `BackHandler` and
 * `Linking`, which this package provides. Other `.native` files stay unused:
 * most of them import native modules this package does not implement. */
const leaves = new Set(["useBackButton", "useDocumentTitle", "useLinking"]);
/** `@react-navigation/drawer` closes its drawer with Escape on the web and with
 * Back through `BackHandler` in the `.native` variant. */
const drawerLeaves = new Set(["addCancelListener"]);

const sourceExtensions = [".js", ".tsx", ".ts"];
// React Navigation 6 points its "react-native" entry at `src`, version 7 at `lib`.
const navigationNative = /[\\/]node_modules[\\/]@react-navigation[\\/]native[\\/](?:lib|src)[\\/]/;
const navigationDrawer = /[\\/]node_modules[\\/]@react-navigation[\\/]drawer[\\/](?:lib|src)[\\/]/;
/** `react-native-drawer-layout` ships a web `Drawer` (it calls `addEventListener` on a
 * view) beside `Drawer.native`, and a `GestureHandler` that does nothing beside
 * `GestureHandler.android` and `.ios`, which use `react-native-gesture-handler`. Every
 * relative import inside the package takes the `.native` file, else the `.android` one. */
const drawerLayout = /[\\/]node_modules[\\/]react-native-drawer-layout[\\/](?:lib|src)[\\/]/;
const drawerLayoutVariants = [".native", ".android"];

/** The first `stem + variant + extension` that exists, or null. */
function variantFile(stem, extension, variants) {
  for (const variant of variants)
    for (const candidate of extension ? [extension] : sourceExtensions) {
      const path = `${stem}${variant}${candidate}`;
      if (existsSync(path)) return path;
    }
  return null;
}

/** Keep the installed library's view and let development builds inspect its resolved
 * screen options. The import is absolute so different installed versions keep their own view. */
function stackViewEntry(root, upstream) {
  const adapter = fileURLToPath(new URL("../src/navigation/stackOptions.ts", import.meta.url));
  const source = [
    "import * as views from " + JSON.stringify(upstream) + ";",
    "import {reviewedNativeStackView} from " + JSON.stringify(adapter) + ";",
    "export * from " + JSON.stringify(upstream) + ";",
    "export const NativeStackView = reviewedNativeStackView(views);",
    "export default NativeStackView;",
    "",
  ].join("\n");
  return navigationEntry(root, "native-stack", source);
}

function navigationEntry(root, name, source) {
  const directory = resolve(root, ".roku/generated/navigation");
  mkdirSync(directory, { recursive: true });
  const path = resolve(
    directory,
    name + "-" + createHash("sha256").update(source).digest("hex").slice(0, 16) + ".mjs",
  );
  if (!existsSync(path) || readFileSync(path, "utf8") !== source) writeFileSync(path, source);
  return path;
}

// Stack 6 moved its header-height context to Elements. Older screens import the
// hook from Stack. Use the Elements installation that supplies the stack's own
// header provider, including when the application has another version installed.
function legacyStackEntry(importer, root) {
  let stackFile, elementsFile;
  try {
    stackFile = createRequire(importer).resolve("@react-navigation/stack/package.json");
    const stack = JSON.parse(readFileSync(stackFile, "utf8"));
    if (!stack.version.startsWith("6.") || typeof stack["react-native"] !== "string") return null;
    elementsFile = createRequire(stackFile).resolve("@react-navigation/elements/package.json");
    const elements = JSON.parse(readFileSync(elementsFile, "utf8"));
    if (typeof elements["react-native"] !== "string") return null;
    const stackEntry = resolve(dirname(stackFile), stack["react-native"]);
    const hookEntry = resolve(dirname(elementsFile), elements["react-native"]);
    return navigationEntry(
      root,
      "stack-6",
      [
        `export * from ${JSON.stringify(stackEntry)};`,
        `export { useHeaderHeight } from ${JSON.stringify(hookEntry)};`,
        "",
      ].join("\n"),
    );
  } catch (error) {
    if (error.code === "MODULE_NOT_FOUND" || error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED")
      return null;
    throw error;
  }
}

export const navigationWorkspaceWarning =
  "React Navigation imports from the workspace use the app's installation to share navigation context.";

/** Use the app's peer when a sibling reaches a copy installed above the app.
 * A package's nested dependency keeps its own resolution. */
export function navigationFromApp(specifier, directory, root) {
  if (!directory || !specifier.startsWith("@react-navigation/")) return false;
  const name = specifier.split("/").slice(0, 2).join("/");
  const app = findPackage(name, root);
  const importer = findPackage(name, directory);
  if (
    !app ||
    !importer ||
    importer.directory === app.directory ||
    realpathSync(importer.directory) === realpathSync(app.directory)
  )
    return false;
  const owner = resolve(importer.directory, "../../..");
  const appPath = relative(realpathSync(owner), realpathSync(root));
  return (
    appPath !== "" && appPath !== ".." && !appPath.startsWith(".." + sep) && !isAbsolute(appPath)
  );
}

export function reactNavigationLeaf(specifier, importer, root, fileOrder) {
  if (specifier === "@react-navigation/stack" && importer && root)
    return legacyStackEntry(importer, root);
  if (!importer || !(specifier.startsWith("./") || specifier.startsWith("../"))) return null;
  const base = resolve(dirname(importer), specifier),
    extension = extname(base),
    stem = extension ? base.slice(0, -extension.length) : base,
    name = stem.split(/[\\/]/).pop();
  if (
    root &&
    name === "NativeStackView" &&
    /[\\/]node_modules[\\/]@react-navigation[\\/]native-stack[\\/](?:lib|src)[\\/]/.test(importer)
  ) {
    const view = resolveRokuRelative(importer, specifier, fileOrder);
    if (view) return stackViewEntry(root, view);
  }
  if (specifier.startsWith("./") && navigationNative.test(importer) && leaves.has(name))
    return variantFile(stem, extension, [".native"]);
  if (navigationDrawer.test(importer) && drawerLeaves.has(name))
    return variantFile(stem, extension, [".native"]);
  if (drawerLayout.test(importer)) return variantFile(stem, extension, drawerLayoutVariants);
  return null;
}
