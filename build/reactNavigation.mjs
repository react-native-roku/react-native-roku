import { existsSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";

/** The platform leaves of `@react-navigation/native` that a Roku build must
 * take from the React Native variant. The portable variant of the first two
 * does nothing on a TV (`useBackButton` never listens for Back) or needs a
 * browser (`useDocumentTitle` reads `document`, `useLinking` reads
 * `window.history`). The React Native variants only call `BackHandler` and
 * `Linking`, which this package provides. Other `.native` files stay unused:
 * most of them import native modules this package does not implement. */
const leaves = new Set(["useBackButton", "useDocumentTitle", "useLinking"]);

export function reactNavigationLeaf(specifier, importer) {
  if (
    !importer ||
    !specifier.startsWith("./") ||
    !/[\\/]node_modules[\\/]@react-navigation[\\/]native[\\/]lib[\\/]/.test(importer)
  )
    return null;
  const base = resolve(dirname(importer), specifier),
    extension = extname(base),
    stem = extension ? base.slice(0, -extension.length) : base;
  if (!leaves.has(stem.split(/[\\/]/).pop())) return null;
  const path = `${stem}.native${extension || ".js"}`;
  return existsSync(path) ? path : null;
}
