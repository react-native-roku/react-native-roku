import { resolveRokuRelative } from "./resolution.mjs";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, extname, resolve } from "node:path";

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
  const directory = resolve(root, ".roku/generated/navigation");
  mkdirSync(directory, { recursive: true });
  const path = resolve(
    directory,
    "native-stack-" + createHash("sha256").update(upstream).digest("hex").slice(0, 16) + ".mjs",
  );
  const adapter = fileURLToPath(new URL("../src/navigation/stackOptions.ts", import.meta.url));
  const source = [
    "import * as views from " + JSON.stringify(upstream) + ";",
    "import {reviewedNativeStackView} from " + JSON.stringify(adapter) + ";",
    "export * from " + JSON.stringify(upstream) + ";",
    "export const NativeStackView = reviewedNativeStackView(views);",
    "export default NativeStackView;",
    "",
  ].join("\n");
  if (!existsSync(path) || readFileSync(path, "utf8") !== source) writeFileSync(path, source);
  return path;
}

export function reactNavigationLeaf(specifier, importer, root, fileOrder) {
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
