import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, resolve, sep } from "node:path";
import { RokuUserError } from "./errors.mjs";
const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"];
export const sourceExtensions = Object.freeze([...extensions]);
export const rokuSourceVariants = Object.freeze([".roku", ".tv", ""]);
const paperRippleLeaf =
  /(?:^|\/)node_modules\/react-native-paper\/(?:src|lib\/(?:module|commonjs))\/components\/TouchableRipple\/TouchableRipple(?:\.[jt]sx?)?$/;
const rokuNativeLeafVariants = Object.freeze([".roku", ".tv", ".native", ""]);
const platformNames = ["roku", "tv", "native", "android", "ios", "default"];

/** Validate and compile the opt-in once when creating a resolver. */
export function readPlatformFileOrder(value, path = "roku.config.json") {
  if (value === undefined) return undefined;
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== "app" && key !== "dependencies")
  )
    throw new RokuUserError(`${path}: "platformFileOrder" accepts app and dependencies scopes.`);
  const order = {};
  for (const [scope, names] of Object.entries(value)) {
    if (
      !Array.isArray(names) ||
      names[0] !== "roku" ||
      names[1] !== "tv" ||
      !names.includes("default") ||
      new Set(names).size !== names.length ||
      !names.every((name) => platformNames.includes(name))
    )
      throw new RokuUserError(
        `${path}: platformFileOrder.${scope} must start with roku and tv, include default and use each of ${platformNames.join(", ")} at most once.`,
      );
    order[scope] = names.map((name) => (name === "default" ? "" : "." + name));
  }
  return order;
}

export function appPlatformFileOrder(root) {
  const path = resolve(root, "roku.config.json");
  if (!existsSync(path)) return undefined;
  return readPlatformFileOrder(JSON.parse(readFileSync(path, "utf8")).platformFileOrder, path);
}

/** The first existing `base` file (or directory index), trying each variant, e.g. `Foo.roku.tsx`. */
export function resolveSourceVariants(base, variants) {
  const extension = extname(base);
  if (extension && !extensions.includes(extension)) return null;
  const stem = extensions.includes(extension) ? base.slice(0, -extension.length) : base;
  const suffixes = extensions.includes(extension)
    ? [...new Set([extension, ...extensions])]
    : extensions;
  for (const prefix of [stem, resolve(base, "index")])
    for (const variant of variants)
      for (const suffix of suffixes) {
        const path = prefix + variant + suffix;
        if (existsSync(path) && statSync(path).isFile()) return path;
      }
  return null;
}
const require = createRequire(import.meta.url);
const domTag =
  /^(?:a|article|aside|button|div|footer|form|header|img|input|label|main|nav|p|section|span|textarea|ul)$/;
const explicitPlatform = /\.(?:roku|tv|native|web|ios|android)\.[cm]?[jt]sx?$/;

function rendersDom(file) {
  const source = readFileSync(file, "utf8");
  if (!/<[a-z]/.test(source)) return false;
  const ts = require("@typescript/typescript6");
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  function visit(node) {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      ts.isIdentifier(node.tagName) &&
      domTag.test(node.tagName.text)
    )
      return true;
    return ts.forEachChild(node, visit);
  }
  return Boolean(visit(ast));
}

/** Whether `file` belongs to one of `packages` (names), judged by its nearest node_modules folder. */
function ownedBy(file, packages) {
  if (!packages?.size) return false;
  const parts = file.split(sep);
  const index = parts.lastIndexOf("node_modules");
  if (index < 0) return false;
  const name = parts[index + 1]?.startsWith("@")
    ? `${parts[index + 1]}/${parts[index + 2]}`
    : parts[index + 1];
  return packages.has(name);
}

/**
 * Source variants apply to portable app/package source, never unqualified native leaves.
 * `nativePackages` names the libraries that supply their own Roku native modules
 * (build/libraryNativeModules.mjs). Roku is a React Native platform to them, so their
 * `.native` file wins over the plain one, which is usually the web implementation.
 */
export function resolveRokuSource(base, order, nativePackages) {
  const scope = base.split(sep).includes("node_modules") ? "dependencies" : "app";
  // Paper's plain TouchableRipple uses DOM press events; its native sibling
  // already falls back to TouchableHighlight outside Android.
  const defaults =
    paperRippleLeaf.test(base.split(sep).join("/")) || ownedBy(base, nativePackages)
      ? rokuNativeLeafVariants
      : rokuSourceVariants;
  const selected = resolveSourceVariants(base, order?.[scope] ?? defaults);
  if (!selected || scope !== "app" || order?.app || explicitPlatform.test(selected))
    return selected;
  // A plain source file can be the web implementation. Keep the usual order
  // for portable files and use the native sibling when the plain file renders DOM.
  const native = resolveSourceVariants(selected, [".native"]);
  return native && rendersDom(selected) ? native : selected;
}

/**
 * Apply app platform rules after the bundler resolves a TypeScript or workspace alias,
 * and the React Native order to the entry file of a library in `nativePackages`.
 */
export function resolveRokuAppAlias(file, order, nativePackages) {
  if (explicitPlatform.test(file)) return null;
  if (file.split(sep).includes("node_modules") && !ownedBy(file, nativePackages)) return null;
  return resolveRokuSource(file, order, nativePackages);
}
export function resolveRokuRelative(importer, specifier, order, nativePackages) {
  return specifier.startsWith(".")
    ? resolveRokuSource(resolve(dirname(importer), specifier), order, nativePackages)
    : null;
}

/** The platform suffixes a file can carry before its extension, in any order of preference. */
export const platformFileSuffixes = Object.freeze([
  ".roku",
  ".tv",
  ".native",
  ".android",
  ".ios",
  ".web",
]);
const platformSuffix = /\.(?:roku|tv|native|android|ios|web)$/;

/**
 * The lookup for the Roku files that a companion supplies in place of a library's own files
 * (build/libraryNativeModules.mjs, `files`), or undefined when there are none. `overlays` is a
 * list of `{ libraryRoot, key, file }`: `key` is a path inside the library without platform
 * suffix or extension. The returned function takes the file a bundler resolved and the file
 * that imported it, and gives the companion's file, or undefined. A file of the library that
 * has any platform variant or extension of the key is replaced. The companion's own file may
 * import the original (the library's file), so the importer of the replacement is skipped.
 */
export function libraryFileOverlay(overlays) {
  if (!overlays?.length) return undefined;
  const table = new Map();
  for (const { libraryRoot, key, file } of overlays)
    for (const base of new Set([libraryRoot, realpathSync(libraryRoot)]))
      table.set(resolve(base, key), file);
  return (path, importer) => {
    const extension = extname(path);
    if (!extensions.includes(extension)) return undefined;
    const file = table.get(path.slice(0, -extension.length).replace(platformSuffix, ""));
    return file && file !== importer ? file : undefined;
  };
}
